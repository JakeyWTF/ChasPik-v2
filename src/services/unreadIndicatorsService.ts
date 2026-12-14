import { supabase } from '../lib/supabase';
import type { TtkCardItem, User } from '../types';
import { fetchBookingsByPoint } from './bookingService';
import { handoverRepository } from './handoverService';
import { fetchTtkCardsFromSupabase } from './supabaseService';
import { teamChatRepository } from './teamChatService';

export type UnreadSection = 'chat' | 'handover' | 'bookings' | 'ttk';

export interface PointUnreadSummary {
  pointCode: string;
  chatUnreadCount: number;
  handoverUnreadCount: number;
  handoverHasUnacknowledged: boolean;
  bookingsUnreadCount: number;
  ttkUnreadCount: number;
  totalUnreadCount: number;
  hasAnyUnread: boolean;
  lastUpdatedAt: string;
}

export const UNREAD_EVENT_NAME = 'chaspik:unread-updated';
const DEFAULT_LOOKBACK_MS = 48 * 60 * 60 * 1000; // 48 hours on first visit

const TTK_CACHE_PREFIX = 'chaspik_ttk_cards_';
const TTK_DELETED_PREFIX = 'chaspik_ttk_deleted_';

export function normalizeUnreadPointCode(pointCode?: string | null): string {
  return String(pointCode || '')
    .trim()
    .toUpperCase();
}

export function resolveUserPointCode(user: User | null): string {
  if (!user) return '';
  const extended = user as User & { point_code?: string };
  return normalizeUnreadPointCode(
    extended.point_code || user.workplace_code || user.raw_point_code || ''
  );
}

export function getSeenStorageKey(pointCode: string, section: UnreadSection): string {
  const code = normalizeUnreadPointCode(pointCode);
  return `chaspik_seen_${code}_${section}`;
}

export function getOrInitSectionLastSeen(
  pointCode: string,
  section: UnreadSection
): string {
  const code = normalizeUnreadPointCode(pointCode);
  const fallbackIso = new Date(Date.now() - DEFAULT_LOOKBACK_MS).toISOString();
  if (!code || typeof window === 'undefined') {
    return fallbackIso;
  }

  const key = getSeenStorageKey(code, section);
  try {
    const existing = window.localStorage.getItem(key);
    if (existing && !Number.isNaN(Date.parse(existing))) {
      return existing;
    }
    window.localStorage.setItem(key, fallbackIso);
    return fallbackIso;
  } catch {
    return fallbackIso;
  }
}

export function markSectionSeen(
  pointCode: string,
  section: UnreadSection,
  seenAtIso?: string
): string {
  const code = normalizeUnreadPointCode(pointCode);
  const iso = seenAtIso || new Date().toISOString();
  if (!code || typeof window === 'undefined') return iso;

  const key = getSeenStorageKey(code, section);
  try {
    window.localStorage.setItem(key, iso);
  } catch {
    // ignore storage quota errors
  }

  window.dispatchEvent(
    new CustomEvent(UNREAD_EVENT_NAME, {
      detail: { pointCode: code, section, seenAt: iso },
    })
  );
  return iso;
}

export function triggerUnreadRefresh(pointCode?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(UNREAD_EVENT_NAME, {
      detail: {
        pointCode: normalizeUnreadPointCode(pointCode),
        refreshOnly: true,
      },
    })
  );
}

export function isSameActorName(
  candidate: string | null | undefined,
  currentUser: User | null
): boolean {
  const cleanCandidate = String(candidate || '')
    .trim()
    .toLowerCase();
  if (!cleanCandidate || !currentUser) return false;

  const variants = [currentUser.name, currentUser.username, currentUser.id]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);

  return variants.some((v) => cleanCandidate === v || cleanCandidate.startsWith(`${v} (`));
}

export function isSameTtkAuthor(card: TtkCardItem, currentUser: User | null): boolean {
  if (!currentUser) return false;
  if (card.authorId && currentUser.id && card.authorId === currentUser.id) {
    return true;
  }
  return isSameActorName(card.authorName, currentUser);
}

function parseTimestampMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

function loadLocalCachedTtkCards(pointCode: string): TtkCardItem[] {
  if (typeof window === 'undefined') return [];
  const slug = normalizeUnreadPointCode(pointCode).replace(/[^A-Z0-9_-]/g, '_');
  if (!slug) return [];

  let cards: TtkCardItem[] = [];
  let deletedIds = new Set<string>();
  try {
    const raw = window.localStorage.getItem(`${TTK_CACHE_PREFIX}${slug}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        cards = parsed.filter((c) => c && typeof c.id === 'string');
      }
    }
  } catch {
    cards = [];
  }
  try {
    const rawDel = window.localStorage.getItem(`${TTK_DELETED_PREFIX}${slug}`);
    if (rawDel) {
      const parsedDel = JSON.parse(rawDel);
      if (Array.isArray(parsedDel)) {
        deletedIds = new Set(parsedDel.map(String));
      }
    }
  } catch {
    deletedIds = new Set();
  }

  return cards.filter((c) => !deletedIds.has(c.id));
}

export function createEmptyUnreadSummary(pointCode = ''): PointUnreadSummary {
  return {
    pointCode: normalizeUnreadPointCode(pointCode),
    chatUnreadCount: 0,
    handoverUnreadCount: 0,
    handoverHasUnacknowledged: false,
    bookingsUnreadCount: 0,
    ttkUnreadCount: 0,
    totalUnreadCount: 0,
    hasAnyUnread: false,
    lastUpdatedAt: new Date().toISOString(),
  };
}

export async function fetchPointUnreadSummary(
  currentUser: User | null
): Promise<PointUnreadSummary> {
  const pointCode = resolveUserPointCode(currentUser);
  if (!pointCode) {
    return createEmptyUnreadSummary('');
  }

  const pointIdForTtk = String(currentUser?.workplace_id || pointCode);

  const chatSeenMs = parseTimestampMs(getOrInitSectionLastSeen(pointCode, 'chat'));
  const handoverSeenMs = parseTimestampMs(getOrInitSectionLastSeen(pointCode, 'handover'));
  const bookingsSeenMs = parseTimestampMs(getOrInitSectionLastSeen(pointCode, 'bookings'));
  const ttkSeenMs = parseTimestampMs(getOrInitSectionLastSeen(pointCode, 'ttk'));

  const [chatRes, handoverRes, bookingsList, ttkRemoteRes] = await Promise.all([
    teamChatRepository.loadMessages(pointCode).catch(() => ({ messages: [] })),
    handoverRepository
      .loadHandovers(pointCode, {
        defaultFromEmployee: currentUser?.name || currentUser?.username || '',
      })
      .catch(() => ({ bundles: [] })),
    fetchBookingsByPoint(pointCode, 100).catch(() => []),
    fetchTtkCardsFromSupabase(pointIdForTtk).catch(() => ({
      cards: [] as TtkCardItem[],
      deletedDemoIds: [] as string[],
    })),
  ]);

  // 1. Chat unread count
  let chatUnreadCount = 0;
  for (const msg of chatRes.messages) {
    if (isSameActorName(msg.sender_name, currentUser)) continue;
    if (parseTimestampMs(msg.created_at) > chatSeenMs) {
      chatUnreadCount += 1;
    }
  }

  // 2. Handover unread count & unacknowledged status
  let handoverUnreadCount = 0;
  let handoverHasUnacknowledged = false;
  const latestBundle = handoverRes.bundles[0];

  if (latestBundle) {
    const h = latestBundle.handover;
    const isOwnHandover = isSameActorName(h.from_employee, currentUser);
    const hUpdatedMs = parseTimestampMs(h.updated_at || h.created_at);

    if (!h.is_acknowledged && !isOwnHandover) {
      handoverHasUnacknowledged = true;
    }

    if (hUpdatedMs > handoverSeenMs) {
      if (!isOwnHandover || !h.is_acknowledged) {
        handoverUnreadCount += 1;
      }
    }

    for (const task of latestBundle.tasks) {
      if (parseTimestampMs(task.created_at) > handoverSeenMs) {
        handoverUnreadCount += 1;
      }
    }
  }

  // 3. Bookings unread count
  let bookingsUnreadCount = 0;
  for (const booking of bookingsList) {
    if (isSameActorName(booking.created_by, currentUser)) continue;
    const bTimeMs = parseTimestampMs(booking.updated_at || booking.created_at);
    if (bTimeMs > bookingsSeenMs) {
      bookingsUnreadCount += 1;
    }
  }

  // 4. TTK unread count (remote + local cache deduplicated)
  const localTtk = loadLocalCachedTtkCards(pointCode);
  const deletedTtkSet = new Set(ttkRemoteRes.deletedDemoIds);
  const ttkById = new Map<string, TtkCardItem>();
  for (const c of [...ttkRemoteRes.cards, ...localTtk]) {
    if (!deletedTtkSet.has(c.id) && !ttkById.has(c.id)) {
      ttkById.set(c.id, c);
    }
  }

  let ttkUnreadCount = 0;
  for (const card of ttkById.values()) {
    if (isSameTtkAuthor(card, currentUser)) continue;
    const cTimeMs = parseTimestampMs(card.updatedAt || card.createdAt);
    if (cTimeMs > ttkSeenMs) {
      ttkUnreadCount += 1;
    }
  }

  const totalUnreadCount =
    chatUnreadCount + handoverUnreadCount + bookingsUnreadCount + ttkUnreadCount;

  return {
    pointCode,
    chatUnreadCount,
    handoverUnreadCount,
    handoverHasUnacknowledged,
    bookingsUnreadCount,
    ttkUnreadCount,
    totalUnreadCount,
    hasAnyUnread: totalUnreadCount > 0,
    lastUpdatedAt: new Date().toISOString(),
  };
}

export function subscribePointUnreadRealtime(
  pointCode: string,
  onRemoteChange: () => void
): () => void {
  const code = normalizeUnreadPointCode(pointCode);
  if (!code) return () => undefined;

  const channel = supabase
    .channel(`point-unread-${code}-${Math.random().toString(36).slice(2, 7)}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'team_chat_messages',
        filter: `point_code=eq.${code}`,
      },
      onRemoteChange
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'shift_handovers',
        filter: `point_code=eq.${code}`,
      },
      onRemoteChange
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'shift_handover_tasks',
        filter: `point_code=eq.${code}`,
      },
      onRemoteChange
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'bookings',
        filter: `point_code=eq.${code}`,
      },
      onRemoteChange
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'users',
        filter: `point_code=eq.${code}`,
      },
      (payload) => {
        const newRow = payload.new as { username?: string } | undefined;
        const oldRow = payload.old as { username?: string } | undefined;
        const uname = String(newRow?.username || oldRow?.username || '');
        if (!uname || uname.startsWith('__ttk_')) {
          onRemoteChange();
        }
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
