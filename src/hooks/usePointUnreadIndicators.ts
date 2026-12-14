import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createEmptyUnreadSummary,
  fetchPointUnreadSummary,
  markSectionSeen,
  PointUnreadSummary,
  resolveUserPointCode,
  subscribePointUnreadRealtime,
  UNREAD_EVENT_NAME,
  UnreadSection,
} from '../services/unreadIndicatorsService';
import type { User } from '../types';

export function usePointUnreadIndicators(currentUser: User | null) {
  const pointCode = resolveUserPointCode(currentUser);
  const [summary, setSummary] = useState<PointUnreadSummary>(() =>
    createEmptyUnreadSummary(pointCode)
  );
  const debounceTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!pointCode) {
      if (isMountedRef.current) setSummary(createEmptyUnreadSummary(''));
      return;
    }
    try {
      const next = await fetchPointUnreadSummary(currentUser);
      if (isMountedRef.current) {
        setSummary(next);
      }
    } catch {
      // keep previous summary on transient network errors
    }
  }, [currentUser, pointCode]);

  const scheduleRefresh = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void refresh();
    }, 300);
  }, [refresh]);

  useEffect(() => {
    setSummary(createEmptyUnreadSummary(pointCode));
    if (!pointCode) return;

    void refresh();

    const unsubscribeRealtime = subscribePointUnreadRealtime(pointCode, scheduleRefresh);

    const handleCustomEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ pointCode?: string; section?: UnreadSection }>).detail;
      if (!detail?.pointCode || detail.pointCode === pointCode) {
        if (detail?.section) {
          // Optimistically zero out that section right away so UI reacts instantaneously
          setSummary((prev) => {
            const next = { ...prev };
            if (detail.section === 'chat') next.chatUnreadCount = 0;
            if (detail.section === 'handover') {
              next.handoverUnreadCount = 0;
            }
            if (detail.section === 'bookings') next.bookingsUnreadCount = 0;
            if (detail.section === 'ttk') next.ttkUnreadCount = 0;
            next.totalUnreadCount =
              next.chatUnreadCount +
              next.handoverUnreadCount +
              next.bookingsUnreadCount +
              next.ttkUnreadCount;
            next.hasAnyUnread = next.totalUnreadCount > 0;
            return next;
          });
        }
        scheduleRefresh();
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key && e.key.startsWith(`chaspik_seen_${pointCode}_`)) {
        scheduleRefresh();
      }
    };

    const handleFocus = () => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    };

    const pollId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    }, 25000);

    window.addEventListener(UNREAD_EVENT_NAME, handleCustomEvent);
    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);

    return () => {
      unsubscribeRealtime();
      window.clearInterval(pollId);
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      window.removeEventListener(UNREAD_EVENT_NAME, handleCustomEvent);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    };
  }, [pointCode, refresh, scheduleRefresh]);

  const markSeen = useCallback(
    (section: UnreadSection) => {
      if (!pointCode) return;
      markSectionSeen(pointCode, section);
    },
    [pointCode]
  );

  return {
    pointCode,
    summary,
    refresh,
    markSeen,
  };
}
