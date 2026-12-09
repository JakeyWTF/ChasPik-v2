import type { Booking } from '../../types/booking';
import {
  formatBookingEndTime,
  hasBookingTimeOverlap,
  timeToServiceMinutes,
} from '../../services/bookingService';

export { formatBookingEndTime, hasBookingTimeOverlap, timeToServiceMinutes };

export function getTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

const RU_MONTHS = [
  'янв',
  'фев',
  'мар',
  'апр',
  'май',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
];
const RU_WEEKDAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

export function formatRussianDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d);
  const today = getTodayDateStr();
  const label = `${RU_WEEKDAYS[dt.getDay()]}, ${d} ${RU_MONTHS[m - 1]}`;
  if (dateStr === today) return `Сегодня · ${label}`;
  return label;
}

export function getCurrentRoundedTime(openHour: number, closeHour: number): string {
  const now = new Date();
  const h = now.getHours();
  const m = now.getMinutes() >= 30 ? 30 : 0;
  const adj = h < openHour ? h + 24 : h;
  if (adj < openHour || adj >= closeHour) {
    const fallbackHour = Math.min(Math.max(openHour, 19), Math.max(openHour, closeHour - 1));
    return `${String(fallbackHour % 24).padStart(2, '0')}:30`;
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function buildShiftTimeSlots(openHour: number, closeHour: number): string[] {
  const slots: string[] = [];
  for (let h = openHour; h < closeHour; h++) {
    const hh = String(h % 24).padStart(2, '0');
    slots.push(`${hh}:00`);
    slots.push(`${hh}:30`);
  }
  return slots;
}

export interface TableLiveState {
  kind: 'free' | 'seated' | 'reserved' | 'soon';
  label: string;
  activeBooking: Booking | null;
  nextBooking: Booking | null;
}

export function computeTableLiveState(
  tableId: string,
  bookingsForDate: Booking[],
  targetTime: string,
  openHour: number
): TableLiveState {
  const activeStatuses = new Set(['pending', 'confirmed', 'seated']);
  const tableBookings = bookingsForDate
    .filter((b) => b.table_id === tableId && activeStatuses.has(b.status))
    .sort(
      (a, b) =>
        timeToServiceMinutes(a.start_time, openHour) -
        timeToServiceMinutes(b.start_time, openHour)
    );

  const targetMin = timeToServiceMinutes(targetTime, openHour);

  const seatedNow =
    tableBookings.find(
      (b) =>
        b.status === 'seated' &&
        targetMin >= timeToServiceMinutes(b.start_time, openHour) - 30 &&
        targetMin < timeToServiceMinutes(b.start_time, openHour) + b.duration_minutes + 30
    ) || tableBookings.find((b) => b.status === 'seated');

  if (seatedNow) {
    const nextAfter =
      tableBookings.find(
        (b) => b.id !== seatedNow.id && timeToServiceMinutes(b.start_time, openHour) > targetMin
      ) || null;
    return {
      kind: 'seated',
      label: `Занят · ${seatedNow.guest_name}`,
      activeBooking: seatedNow,
      nextBooking: nextAfter,
    };
  }

  const covering = tableBookings.find((b) => {
    const s = timeToServiceMinutes(b.start_time, openHour);
    return targetMin >= s && targetMin < s + b.duration_minutes;
  });

  if (covering) {
    return {
      kind: 'reserved',
      label: `Бронь ${covering.start_time}`,
      activeBooking: covering,
      nextBooking:
        tableBookings.find(
          (b) => b.id !== covering.id && timeToServiceMinutes(b.start_time, openHour) > targetMin
        ) || null,
    };
  }

  const upcomingSoon = tableBookings.find((b) => {
    const s = timeToServiceMinutes(b.start_time, openHour);
    return s > targetMin && s - targetMin <= 60;
  });

  if (upcomingSoon) {
    return {
      kind: 'soon',
      label: `Скоро · ${upcomingSoon.start_time}`,
      activeBooking: null,
      nextBooking: upcomingSoon,
    };
  }

  const nextLater =
    tableBookings.find((b) => timeToServiceMinutes(b.start_time, openHour) > targetMin) || null;

  return {
    kind: 'free',
    label: nextLater ? `Свободен до ${nextLater.start_time}` : 'Свободен',
    activeBooking: null,
    nextBooking: nextLater,
  };
}

// ============================================================================
// Клиентская агрегация базы гостей и VIP по point_code + bookings
// ============================================================================

export interface BookingGuestProfile {
  id: string;
  point_code: string;
  name: string;
  phone: string;
  vip: boolean;
  visitsCount: number;
  lastVisitDate: string;
  notes: string;
  isManual?: boolean;
}

const GUEST_STORAGE_PREFIX = 'chaspik_booking_guests_v1_';

export function normalizeGuestPhoneKey(phone: string, fallbackName = ''): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length >= 6) return `ph_${digits}`;
  return `nm_${String(fallbackName || '').trim().toLowerCase()}`;
}

export function loadSavedBookingGuests(pointCode: string): BookingGuestProfile[] {
  try {
    const raw = localStorage.getItem(`${GUEST_STORAGE_PREFIX}${pointCode}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveBookingGuestsToStorage(
  pointCode: string,
  guests: BookingGuestProfile[]
): void {
  try {
    localStorage.setItem(`${GUEST_STORAGE_PREFIX}${pointCode}`, JSON.stringify(guests));
  } catch {
    // ignore storage errors
  }
}

export function mergeBookingsIntoGuests(
  pointCode: string,
  bookings: Booking[],
  savedProfiles: BookingGuestProfile[]
): BookingGuestProfile[] {
  const map = new Map<string, BookingGuestProfile>();

  // 1. Seed map from saved profiles (VIP flags, custom notes, manual contacts)
  for (const saved of savedProfiles) {
    const key = normalizeGuestPhoneKey(saved.phone, saved.name);
    map.set(key, {
      ...saved,
      point_code: pointCode,
      visitsCount: saved.isManual ? saved.visitsCount || 0 : 0,
    });
  }

  // 2. Aggregate real visits from Supabase bookings
  for (const b of bookings) {
    const key = normalizeGuestPhoneKey(b.guest_phone, b.guest_name);
    const existing = map.get(key);
    const countsAsVisit = b.status !== 'cancelled' && b.status !== 'no_show';
    const isVipSource = b.source === 'vip_concierge';

    if (!existing) {
      map.set(key, {
        id: key,
        point_code: pointCode,
        name: b.guest_name || 'Гость',
        phone: b.guest_phone || '',
        vip: isVipSource,
        visitsCount: countsAsVisit ? 1 : 0,
        lastVisitDate: b.date,
        notes: b.notes || '',
      });
    } else {
      map.set(key, {
        ...existing,
        name: existing.name || b.guest_name,
        phone: existing.phone || b.guest_phone,
        vip: existing.vip || isVipSource,
        visitsCount: existing.visitsCount + (countsAsVisit ? 1 : 0),
        lastVisitDate:
          !existing.lastVisitDate || b.date > existing.lastVisitDate
            ? b.date
            : existing.lastVisitDate,
        notes: existing.notes || b.notes || '',
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.vip !== b.vip) return a.vip ? -1 : 1;
    if (b.visitsCount !== a.visitsCount) return b.visitsCount - a.visitsCount;
    return a.name.localeCompare(b.name, 'ru');
  });
}
