export type TableZone = 'main' | 'bar' | 'vip' | 'terrace';

export type TableShape = 'round' | 'rect' | 'booth' | 'bar_stool';

export type BookingStatus =
  | 'pending'
  | 'confirmed'
  | 'seated'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export type BookingSource = 'phone' | 'walk_in' | 'web' | 'vip_concierge';

export type WaitlistZone = 'any' | TableZone;

export type WaitlistStatus = 'waiting' | 'seated' | 'cancelled' | 'expired';

export const DEFAULT_BOOKING_OPEN_HOUR = 12;
export const DEFAULT_BOOKING_CLOSE_HOUR = 26; // 02:00 следующего дня (ночная смена)
export const DEFAULT_BOOKING_DURATION_MINUTES = 120;

export const BOOKING_FIELD_LIMITS = {
  venueNameMax: 100,
  cityMax: 80,
  tableLabelMax: 20,
  guestNameMax: 100,
  phoneMin: 3,
  phoneMax: 32,
  notesMax: 400,
  waitlistNotesMax: 300,
  datePattern: /^\d{4}-\d{2}-\d{2}$/,
  timePattern: /^\d{2}:\d{2}$/,
  minOpenHour: 0,
  maxOpenHour: 23,
  minCloseHour: 1,
  maxCloseHour: 28,
  minSeats: 1,
  maxSeats: 24,
  minParty: 1,
  maxParty: 30,
  minDuration: 30,
  maxDuration: 480,
  minWaitlistQuotedMinutes: 5,
  maxWaitlistQuotedMinutes: 240,
  minPos: 4,
  maxPos: 96,
  maxDeposit: 1_000_000,
} as const;

export const ACTIVE_BOOKING_STATUSES: readonly BookingStatus[] = [
  'pending',
  'confirmed',
  'seated',
];

export const TERMINAL_BOOKING_STATUSES: readonly BookingStatus[] = [
  'completed',
  'cancelled',
  'no_show',
];

export const BOOKING_ZONE_LABELS: Record<TableZone, string> = {
  main: 'Основной зал',
  bar: 'Барная стойка',
  vip: 'VIP-лаунж',
  terrace: 'Терраса',
};

export const WAITLIST_ZONE_LABELS: Record<WaitlistZone, string> = {
  any: 'Любая зона',
  main: 'Основной зал',
  bar: 'Барная стойка',
  vip: 'VIP-лаунж',
  terrace: 'Терраса',
};

export const TABLE_SHAPE_LABELS: Record<TableShape, string> = {
  round: 'Круглый',
  rect: 'Прямоугольный',
  booth: 'Диван / кабина',
  bar_stool: 'Барное место',
};

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  pending: 'Ожидает подтверждения',
  confirmed: 'Подтверждена',
  seated: 'Гости за столом',
  completed: 'Завершена',
  cancelled: 'Отменена',
  no_show: 'Не пришли',
};

export const BOOKING_SOURCE_LABELS: Record<BookingSource, string> = {
  phone: 'Телефон',
  walk_in: 'С порога',
  web: 'Онлайн',
  vip_concierge: 'Консьерж',
};

export const WAITLIST_STATUS_LABELS: Record<WaitlistStatus, string> = {
  waiting: 'В очереди',
  seated: 'Посажены',
  cancelled: 'Отменено',
  expired: 'Истекло',
};

/**
 * Настройки модуля бронирования для конкретной точки (таблица booking_settings)
 */
export interface BookingSettings {
  id?: string;
  point_code: string;
  venue_name: string;
  city: string;
  open_hour: number;
  close_hour: number;
  default_duration_minutes: number;
  seeded: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface SaveBookingSettingsInput {
  venue_name?: string;
  city?: string;
  open_hour?: number;
  close_hour?: number;
  default_duration_minutes?: number;
  seeded?: boolean;
}

/**
 * Стол на схеме зала (таблица booking_tables)
 */
export interface BookingTable {
  id: string;
  point_code: string;
  label: string;
  zone: TableZone;
  seats: number;
  shape: TableShape;
  pos_x: number;
  pos_y: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface CreateBookingTableInput {
  label: string;
  zone: TableZone;
  seats: number;
  shape: TableShape;
  pos_x: number;
  pos_y: number;
  is_active?: boolean;
}

export interface UpdateBookingTableInput {
  label?: string;
  zone?: TableZone;
  seats?: number;
  shape?: TableShape;
  pos_x?: number;
  pos_y?: number;
  is_active?: boolean;
}

/**
 * Бронирование стола (таблица bookings)
 */
export interface Booking {
  id: string;
  point_code: string;
  table_id: string;
  guest_id?: string | null;
  guest_name: string;
  guest_phone: string;
  party_size: number;
  date: string; // YYYY-MM-DD
  start_time: string; // HH:MM
  duration_minutes: number; // 30..480
  status: BookingStatus;
  source: BookingSource;
  deposit: number;
  notes: string;
  is_vip?: boolean;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface CreateBookingInput {
  table_id: string;
  guest_id?: string | null;
  guest_name: string;
  guest_phone: string;
  party_size: number;
  date: string;
  start_time: string;
  duration_minutes: number;
  status?: BookingStatus;
  source?: BookingSource;
  deposit?: number;
  notes?: string;
  is_vip?: boolean;
  created_by?: string | null;
}

export interface UpdateBookingInput {
  table_id?: string;
  guest_id?: string | null;
  guest_name?: string;
  guest_phone?: string;
  party_size?: number;
  date?: string;
  start_time?: string;
  duration_minutes?: number;
  status?: BookingStatus;
  source?: BookingSource;
  deposit?: number;
  notes?: string;
  is_vip?: boolean;
}

export interface BookingOverlapCheckParams {
  table_id: string;
  date: string;
  start_time: string;
  duration_minutes: number;
  exclude_booking_id?: string;
  open_hour?: number;
}

export interface BookingOverlapCheckResult {
  hasOverlap: boolean;
  conflictingBooking: Booking | null;
}

/**
 * Запись в листе ожидания (таблица booking_waitlist)
 */
export interface BookingWaitlistEntry {
  id: string;
  point_code: string;
  guest_name: string;
  guest_phone: string;
  party_size: number;
  preferred_zone: WaitlistZone;
  quoted_minutes: number;
  date: string; // YYYY-MM-DD
  status: WaitlistStatus;
  assigned_table_id?: string | null;
  notes: string;
  created_at?: string;
  updated_at?: string;
}

export interface CreateBookingWaitlistInput {
  guest_name: string;
  guest_phone: string;
  party_size: number;
  preferred_zone?: WaitlistZone;
  quoted_minutes?: number;
  date: string;
  notes?: string;
}

export interface UpdateBookingWaitlistInput {
  guest_name?: string;
  guest_phone?: string;
  party_size?: number;
  preferred_zone?: WaitlistZone;
  quoted_minutes?: number;
  date?: string;
  status?: WaitlistStatus;
  assigned_table_id?: string | null;
  notes?: string;
}

export interface SeatWaitlistEntryInput {
  entry_id: string;
  table_id: string;
  start_time: string;
  duration_minutes?: number;
  notes?: string;
}

export interface SeedBookingDemoResult {
  seeded: boolean;
  settings: BookingSettings;
  tablesCount: number;
  bookingsCount: number;
}
