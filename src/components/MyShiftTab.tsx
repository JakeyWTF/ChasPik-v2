import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  ClipboardCheck,
  CalendarCheck2,
  MessageSquare,
  ArrowLeftRight,
  PackagePlus,
  Crown,
  ChevronRight,
  Sparkles,
  X,
  Store,
  Loader2,
} from 'lucide-react';
import { PointPremiumStatus, User } from '../types';
import { triggerHaptic } from '../lib/telegram';
import { useLanguage } from '../contexts/LanguageContext';
import { TtkBaseView } from './TtkBaseView';
import { BookingModule } from './booking/BookingModule';
import { TeamChatModule } from './chat/TeamChatModule';
import { HandoverModule } from './handover/HandoverModule';
import { OrdersConstructorStubView } from './orders/OrdersConstructorStubView';
import { RevisionModule } from './revision/RevisionModule';
import { PremiumAccessStub } from './PremiumAccessStub';
import { fetchPointPremiumStatusFromSupabase } from '../services/supabaseService';
import type { PointUnreadSummary } from '../services/unreadIndicatorsService';

type PremiumFeatureId = 'ttk' | 'revisions' | 'booking' | 'chat' | 'handover' | 'orders';

interface PremiumFeatureItem {
  id: PremiumFeatureId;
  title: string;
  subtitle: string;
  detail: string;
  badgeText?: string;
  badgeStyleClass?: string;
  icon: React.ComponentType<{ className?: string }>;
  iconBgClass: string;
  iconColorClass: string;
}

interface MyShiftTabProps {
  currentUser: User | null;
  isSuperadmin?: boolean;
  unreadSummary?: PointUnreadSummary;
  onUserUpdated?: (user: User) => void;
}

export const MyShiftTab: React.FC<MyShiftTabProps> = ({
  currentUser,
  isSuperadmin = false,
  unreadSummary,
  onUserUpdated,
}) => {
  const { t } = useLanguage();
  const [activeFeature, setActiveFeature] = useState<PremiumFeatureItem | null>(null);
  const [showTtkView, setShowTtkView] = useState(false);
  const [showBookingView, setShowBookingView] = useState(false);
  const [showRevisionView, setShowRevisionView] = useState(false);
  const [showHandoverView, setShowHandoverView] = useState(false);
  const [showChatView, setShowChatView] = useState(false);
  const [showOrdersStubView, setShowOrdersStubView] = useState(false);

  const [returnToChat, setReturnToChat] = useState(false);
  const [initialTtkId, setInitialTtkId] = useState<string | null>(null);
  const [initialRevisionId, setInitialRevisionId] = useState<string | null>(null);
  const [initialHandoverId, setInitialHandoverId] = useState<string | null>(null);
  const [initialBookingDate, setInitialBookingDate] = useState<string | null>(null);
  const [initialBookingId, setInitialBookingId] = useState<string | null>(null);

  const [premiumStatus, setPremiumStatus] = useState<PointPremiumStatus | null>(null);
  const [isCheckingAccess, setIsCheckingAccess] = useState(true);
  const [isRefreshingAccess, setIsRefreshingAccess] = useState(false);
  const [superadminBypass, setSuperadminBypass] = useState(false);

  const realUserId =
    currentUser?.id && !currentUser.id.startsWith('superadmin-')
      ? currentUser.id
      : undefined;

  const loadPremiumStatus = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) {
        setIsRefreshingAccess(true);
      } else {
        setIsCheckingAccess((prev) => (premiumStatus ? prev : true));
      }

      try {
        const status = await fetchPointPremiumStatusFromSupabase({
          pointCode: currentUser?.workplace_code,
          userId: realUserId,
          isSuperadmin,
        });
        setPremiumStatus(status);
        if (!status.has_access && !isSuperadmin) {
          setShowTtkView(false);
          setShowBookingView(false);
          setShowRevisionView(false);
          setShowHandoverView(false);
          setShowChatView(false);
          setShowOrdersStubView(false);
          setReturnToChat(false);
          setActiveFeature(null);
        }
      } catch (err) {
        console.warn('Failed to fetch premium status:', err);
        setPremiumStatus((prev) =>
          prev || {
            point_id: currentUser?.workplace_id || '',
            point_code: currentUser?.workplace_code || '',
            point_name: currentUser?.workplace_name || currentUser?.workplace_code || '',
            point_premium_enabled: false,
            user_premium_enabled: Boolean(currentUser?.premium_enabled),
            has_access: Boolean(currentUser?.premium_enabled),
            active_tg_users_count: 0,
            tg_linked_users_count: 0,
            total_users_count: 0,
            required_active_users: 3,
            current_user_has_tg: Boolean(
              currentUser?.telegram_id && /^\d{4,}$/.test(currentUser.telegram_id)
            ),
            current_user_has_activity: Boolean(currentUser?.has_schedule_activity),
          }
        );
      } finally {
        setIsCheckingAccess(false);
        setIsRefreshingAccess(false);
      }
    },
    [
      currentUser?.workplace_code,
      currentUser?.workplace_id,
      currentUser?.workplace_name,
      currentUser?.premium_enabled,
      currentUser?.telegram_id,
      currentUser?.has_schedule_activity,
      realUserId,
      isSuperadmin,
      premiumStatus,
    ]
  );

  useEffect(() => {
    setSuperadminBypass(false);
    setPremiumStatus(null);
    setIsCheckingAccess(true);
  }, [currentUser?.id, currentUser?.workplace_code, isSuperadmin]);

  useEffect(() => {
    void loadPremiumStatus(false);
  }, [currentUser?.id, currentUser?.workplace_code, currentUser?.telegram_id, currentUser?.premium_enabled, isSuperadmin]);

  // Auto-refresh access status when window regains focus (e.g. after superadmin enables it)
  useEffect(() => {
    const handleFocus = () => {
      void loadPremiumStatus(true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadPremiumStatus(true);
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [loadPremiumStatus]);

  useEffect(() => {
    if (!activeFeature) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveFeature(null);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [activeFeature]);

  const hasEffectiveAccess = premiumStatus
    ? Boolean(premiumStatus.has_access || (isSuperadmin && superadminBypass))
    : Boolean(currentUser?.premium_enabled);

  if (isCheckingAccess && !premiumStatus) {
    return (
      <div className="px-4 py-12 flex flex-col items-center justify-center gap-3 text-center">
        <Loader2 className="w-7 h-7 animate-spin text-teal-500" />
        <p className="text-xs font-semibold text-gray-500 dark:text-neutral-400">
          {t.myShift.premiumAccess.checkingStatusLabel}
        </p>
      </div>
    );
  }

  if (!hasEffectiveAccess && premiumStatus) {
    return (
      <PremiumAccessStub
        currentUser={currentUser}
        status={premiumStatus}
        isSuperadmin={isSuperadmin}
        isRefreshing={isRefreshingAccess}
        onRefreshStatus={() => loadPremiumStatus(true)}
        onUserUpdated={onUserUpdated}
        onSuperadminBypass={isSuperadmin ? () => setSuperadminBypass(true) : undefined}
      />
    );
  }

  const features: PremiumFeatureItem[] = [
    {
      id: 'ttk',
      title: t.myShift.features.ttkTitle,
      subtitle: t.myShift.features.ttkSub,
      detail: t.myShift.features.ttkDetail,
      icon: BookOpen,
      iconBgClass: 'bg-indigo-500/15 border-indigo-500/30',
      iconColorClass: 'text-indigo-400',
    },
    {
      id: 'revisions',
      title: t.myShift.features.revisionsTitle,
      subtitle: t.myShift.features.revisionsSub,
      detail: t.myShift.features.revisionsDetail,
      icon: ClipboardCheck,
      iconBgClass: 'bg-teal-500/15 border-teal-500/30',
      iconColorClass: 'text-teal-400',
    },
    {
      id: 'booking',
      title: t.myShift.features.bookingTitle,
      subtitle: t.myShift.features.bookingSub,
      detail: t.myShift.features.bookingDetail,
      icon: CalendarCheck2,
      iconBgClass: 'bg-blue-500/15 border-blue-500/30',
      iconColorClass: 'text-blue-400',
    },
    {
      id: 'chat',
      title: t.myShift.features.chatTitle,
      subtitle: t.myShift.features.chatSub,
      detail: t.myShift.features.chatDetail,
      icon: MessageSquare,
      iconBgClass: 'bg-emerald-500/15 border-emerald-500/30',
      iconColorClass: 'text-emerald-400',
    },
    {
      id: 'handover',
      title: t.myShift.features.handoverTitle,
      subtitle: t.myShift.features.handoverSub,
      detail: t.myShift.features.handoverDetail,
      icon: ArrowLeftRight,
      iconBgClass: 'bg-amber-500/15 border-amber-500/30',
      iconColorClass: 'text-amber-400',
    },
    {
      id: 'orders',
      title: 'Конструктор заявок',
      subtitle: 'Сбор и оформление заявок по точке',
      detail: 'Быстрый сбор заявок по позициям и нуждам смены.',
      badgeText: 'Скоро',
      badgeStyleClass:
        'bg-amber-100/90 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-300/80 dark:border-amber-500/30',
      icon: PackagePlus,
      iconBgClass: 'bg-violet-500/15 border-violet-500/30',
      iconColorClass: 'text-violet-400',
    },
  ];

  const pointLabel =
    currentUser?.workplace_name &&
    currentUser?.workplace_code &&
    currentUser.workplace_name !== currentUser.workplace_code
      ? `${currentUser.workplace_name} (${currentUser.workplace_code})`
      : currentUser?.workplace_name || currentUser?.workplace_code || '';

  const resolvedPointCode =
    (currentUser as (User & { point_code?: string }) | null)?.point_code ||
    currentUser?.workplace_code ||
    '';

  const handleBackFromSubView = (closeCurrent: () => void) => {
    closeCurrent();
    setInitialTtkId(null);
    setInitialRevisionId(null);
    setInitialHandoverId(null);
    setInitialBookingDate(null);
    setInitialBookingId(null);
    if (returnToChat) {
      setReturnToChat(false);
      setShowChatView(true);
    }
  };

  if (showChatView) {
    return (
      <TeamChatModule
        currentUser={currentUser}
        pointCode={resolvedPointCode}
        onBack={() => {
          setShowChatView(false);
          setReturnToChat(false);
        }}
        onNavigateToTtk={(ttkId) => {
          setReturnToChat(true);
          setInitialTtkId(ttkId || null);
          setShowChatView(false);
          setShowTtkView(true);
        }}
        onNavigateToRevision={(revisionId) => {
          setReturnToChat(true);
          setInitialRevisionId(revisionId || null);
          setShowChatView(false);
          setShowRevisionView(true);
        }}
        onNavigateToHandover={(handoverId) => {
          setReturnToChat(true);
          setInitialHandoverId(handoverId || null);
          setShowChatView(false);
          setShowHandoverView(true);
        }}
        onNavigateToBooking={(date, bookingId) => {
          setReturnToChat(true);
          setInitialBookingDate(date || null);
          setInitialBookingId(bookingId || null);
          setShowChatView(false);
          setShowBookingView(true);
        }}
      />
    );
  }

  if (showTtkView) {
    return (
      <TtkBaseView
        currentUser={currentUser}
        initialCardId={initialTtkId}
        onBack={() => handleBackFromSubView(() => setShowTtkView(false))}
      />
    );
  }

  if (showBookingView) {
    return (
      <BookingModule
        currentUser={currentUser}
        pointCode={resolvedPointCode}
        initialDate={initialBookingDate}
        initialBookingId={initialBookingId}
        onBack={() => handleBackFromSubView(() => setShowBookingView(false))}
      />
    );
  }

  if (showRevisionView) {
    return (
      <RevisionModule
        currentUser={currentUser}
        pointCode={resolvedPointCode}
        initialRevisionId={initialRevisionId}
        onBack={() => handleBackFromSubView(() => setShowRevisionView(false))}
      />
    );
  }

  if (showHandoverView) {
    return (
      <HandoverModule
        currentUser={currentUser}
        pointCode={resolvedPointCode}
        initialHandoverId={initialHandoverId}
        onBack={() => handleBackFromSubView(() => setShowHandoverView(false))}
      />
    );
  }

  if (showOrdersStubView) {
    return (
      <OrdersConstructorStubView
        currentUser={currentUser}
        pointCode={resolvedPointCode}
        onBack={() => setShowOrdersStubView(false)}
      />
    );
  }

  return (
    <div className="px-4 py-3 pb-24 space-y-4">
      {/* Section Header */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-extrabold text-gray-900 dark:text-white font-sans flex items-center gap-1.5">
              <span>{t.myShift.title}</span>
            </h2>
            <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-blue-100/80 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-300/80 dark:border-blue-500/30">
              {t.myShift.betaBadge}
            </span>
          </div>
        </div>

        <p className="text-xs text-gray-500 dark:text-neutral-400">{t.myShift.subtitle}</p>
      </div>

      {/* Compact Active Point Strip */}
      {pointLabel && (
        <div className="px-3.5 py-2.5 rounded-2xl bg-neutral-100 dark:bg-neutral-800/60 border border-gray-200/80 dark:border-neutral-800 flex items-center gap-2 text-xs">
          <Store className="w-4 h-4 text-teal-500 flex-shrink-0" />
          <span className="text-gray-500 dark:text-neutral-400 font-medium flex-shrink-0">
            {t.myShift.modalPointHintPrefix}
          </span>
          <span className="font-bold text-gray-900 dark:text-white truncate">{pointLabel}</span>
        </div>
      )}

      {/* Five Clickable Premium Feature Cards */}
      <div className="space-y-2.5">
        {features.map((feat) => {
          const IconComponent = feat.icon;
          const chatCount = feat.id === 'chat' ? unreadSummary?.chatUnreadCount || 0 : 0;
          const hasSectionDot =
            (feat.id === 'handover' && (unreadSummary?.handoverUnreadCount || 0) > 0) ||
            (feat.id === 'booking' && (unreadSummary?.bookingsUnreadCount || 0) > 0) ||
            (feat.id === 'ttk' && (unreadSummary?.ttkUnreadCount || 0) > 0);

          return (
            <button
              key={feat.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setReturnToChat(false);
                if (feat.id === 'ttk') {
                  setInitialTtkId(null);
                  setShowTtkView(true);
                } else if (feat.id === 'revisions') {
                  setInitialRevisionId(null);
                  setShowRevisionView(true);
                } else if (feat.id === 'booking') {
                  setInitialBookingDate(null);
                  setInitialBookingId(null);
                  setShowBookingView(true);
                } else if (feat.id === 'handover') {
                  setInitialHandoverId(null);
                  setShowHandoverView(true);
                } else if (feat.id === 'chat') {
                  setShowChatView(true);
                } else if (feat.id === 'orders') {
                  setShowOrdersStubView(true);
                } else {
                  setActiveFeature(feat);
                }
              }}
              className="w-full text-left p-3.5 rounded-2xl bg-white dark:bg-neutral-900 hover:bg-gray-50 dark:hover:bg-neutral-800/75 active:scale-[0.99] border border-gray-100 dark:border-neutral-800 hover:border-amber-400/50 dark:hover:border-amber-500/40 shadow-sm transition cursor-pointer flex items-center justify-between gap-3 group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`relative w-10 h-10 rounded-xl border flex items-center justify-center flex-shrink-0 ${feat.iconBgClass}`}
                >
                  <IconComponent className={`w-5 h-5 ${feat.iconColorClass}`} />
                  {hasSectionDot && (
                    <span
                      aria-label="Есть новые обновления"
                      className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white dark:ring-neutral-900"
                    />
                  )}
                  {chatCount > 0 && (
                    <span
                      aria-label={`Непрочитанных сообщений: ${chatCount}`}
                      className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold leading-none flex items-center justify-center ring-2 ring-white dark:ring-neutral-900 tabular-nums"
                    >
                      {chatCount > 99 ? '99+' : chatCount}
                    </span>
                  )}
                </div>

                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-extrabold text-gray-900 dark:text-white leading-snug">
                      {feat.title}
                    </span>
                    <span
                      className={`text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded-md border flex-shrink-0 ${
                        feat.badgeStyleClass ||
                        'bg-blue-100/80 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-300/80 dark:border-blue-500/30'
                      }`}
                    >
                      {feat.badgeText || t.myShift.betaBadge}
                    </span>
                    {hasSectionDot && (
                      <span className="w-2 h-2 rounded-full bg-rose-500 flex-shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-neutral-400 leading-snug line-clamp-2">
                    {feat.subtitle}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-shrink-0">
                {chatCount > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                    {chatCount > 99 ? '99+' : chatCount}
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-gray-400 dark:text-neutral-500 group-hover:text-amber-500 dark:group-hover:text-amber-300 transition" />
              </div>
            </button>
          );
        })}
      </div>

      {/* "Coming Soon in Premium" Placeholder Modal */}
      {activeFeature &&
        (() => {
          const ActiveIcon = activeFeature.icon;
          return (
            <div
              className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
              onClick={() => setActiveFeature(null)}
              role="dialog"
              aria-modal="true"
              aria-label={activeFeature.title}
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
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center flex-shrink-0 ${activeFeature.iconBgClass}`}
                    >
                      <ActiveIcon className={`w-5 h-5 ${activeFeature.iconColorClass}`} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-base font-extrabold text-gray-900 dark:text-white truncate">
                        {activeFeature.title}
                      </h3>
                      <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                        <Sparkles className="w-3 h-3" />
                        <span>{t.myShift.comingSoonBadge}</span>
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setActiveFeature(null);
                    }}
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 text-gray-500 dark:text-neutral-300 flex items-center justify-center transition cursor-pointer flex-shrink-0"
                    aria-label={t.common.close}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Body */}
                <div className="p-4 space-y-3">
                  <div className="p-3.5 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 space-y-1.5">
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                      <Crown className="w-3.5 h-3.5" />
                      <span>{t.myShift.comingSoonBadge}</span>
                    </div>
                    <p className="text-xs text-gray-800 dark:text-neutral-200 leading-relaxed font-medium">
                      {t.myShift.modalNoticePrefix} «
                      <strong className="font-extrabold">{activeFeature.title}</strong>»{' '}
                      {t.myShift.modalNoticeBody}
                    </p>
                  </div>

                  <p className="text-xs text-gray-600 dark:text-neutral-400 leading-relaxed px-0.5">
                    {activeFeature.detail}
                  </p>
                </div>

                {/* Footer */}
                <div className="px-4 pb-4 pt-1 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setActiveFeature(null);
                    }}
                    className="w-full py-3 px-4 rounded-2xl bg-[#1E88E5] hover:bg-blue-500 active:scale-[0.99] text-white font-extrabold text-sm shadow-lg shadow-blue-600/20 transition cursor-pointer"
                  >
                    {t.myShift.acknowledgeBtn}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
};
