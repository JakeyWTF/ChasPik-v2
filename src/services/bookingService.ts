import { supabase } from '../lib/supabase';
import {
  ACTIVE_BOOKING_STATUSES,
  BOOKING_FIELD_LIMITS,
  DEFAULT_BOOKING_CLOSE_HOUR,
  DEFAULT_BOOKING_DURATION_MINUTES,
  DEFAULT_BOOKING_OPEN_HOUR,
  type Booking,
  type BookingOverlapCheckParams,
  type BookingOverlapCheckResult,
  type BookingSettings,
  type BookingSource,
  type BookingStatus,
  type BookingTable,
  type BookingWaitlistEntry,
  type CreateBookingInput,
  type CreateBookingTableInput,
  type CreateBookingWaitlistInput,
  type SaveBookingSettingsInput,
  type SeatWaitlistEntryInput,
  type SeedBookingDemoResult,
  type TableShape,
  type TableZone,
  type UpdateBookingInput,
  type UpdateBookingTableInput,
  type UpdateBookingWaitlistInput,
  type WaitlistStatus,
  type WaitlistZone,
} from '../types/booking';

const TABLE_SETTINGS = 'booking_settings';
const TABLE_TABLES = 'booking_tables';
const TABLE_BOOKINGS = 'bookings';
const TABLE_WAITLIST = 'booking_waitlist';

const ACTIVE_STATUS_SET = new Set<BookingStatus>(ACTIVE_BOOKING_STATUSES);
const LOCAL_SETTINGS_META_PREFIX = 'chaspik_booking_meta_';
const WAITLIST_META_REGEX = /^\[\[meta:([^\]]+)\]\]\s*/;

function normalizePointCode(pointCode: string): string {
  const normalized = String(pointCode || '').trim().toUpperCase();
  if (!normalized) {
    throw new Error('Не указан код точки (point_code)');
  }
  return normalized;
}

function clampString(value: unknown, maxLength: number): string {
  return String(value ?? '').trim().slice(0, maxLength);
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function clampCoordInt(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(BOOKING_FIELD_LIMITS.minPos, Math.min(BOOKING_FIELD_LIMITS.maxPos, Math.round(num)));
}

function getTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function assertValidDateStr(dateStr: string): string {
  const trimmed = String(dateStr || '').trim();
  if (!BOOKING_FIELD_LIMITS.datePattern.test(trimmed)) {
    throw new Error('Неверный формат даты. Ожидается YYYY-MM-DD.');
  }
  return trimmed;
}

function normalizeTimeStr(timeStr: string): string {
  const trimmed = String(timeStr || '').trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) {
    throw new Error('Неверный формат времени. Ожидается HH:MM.');
  }
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    throw new Error('Некорректное значение времени (часы 00–23, минуты 00–59).');
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function formatSupabaseBookingError(action: string, error: any, tableName: string): Error {
  const code = String(error?.code || '');
  const message = String(error?.message || '').trim();
  const lower = message.toLowerCase();

  if (code === '42P01' || (lower.includes('relation') && lower.includes('does not exist'))) {
    return new Error(`${action}: таблица ${tableName} не найдена в Supabase (${message})`);
  }
  if (code === '42703' || code === 'PGRST204' || lower.includes('schema cache')) {
    return new Error(`${action}: несовпадение колонок в таблице ${tableName} (${message})`);
  }
  if (code === '42501' || lower.includes('row-level security') || lower.includes('permission denied')) {
    return new Error(`${action}: доступ ограничен политикой RLS таблицы ${tableName} (${message})`);
  }
  return new Error(`${action}: ${message || 'ошибка Supabase'}${code ? ` (${code})` : ''}`);
}

interface LocalSettingsMeta {
  venue_name?: string;
  city?: string;
  seeded?: boolean;
}

function readLocalSettingsMeta(pointCode: string): LocalSettingsMeta {
  try {
    const raw = localStorage.getItem(`${LOCAL_SETTINGS_META_PREFIX}${pointCode}`);
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

function writeLocalSettingsMeta(pointCode: string, patch: LocalSettingsMeta): void {
  try {
    const prev = readLocalSettingsMeta(pointCode);
    localStorage.setItem(
      `${LOCAL_SETTINGS_META_PREFIX}${pointCode}`,
      JSON.stringify({ ...prev, ...patch })
    );
  } catch {
    // ignore storage errors
  }
}

function encodeWaitlistNotes(
  notes: string,
  meta: { zone?: WaitlistZone; quoted?: number; date?: string }
): string {
  const zone = meta.zone || 'any';
  const quoted = meta.quoted ?? 20;
  const date = meta.date || getTodayDateStr();
  const cleanNotes = String(notes || '').replace(WAITLIST_META_REGEX, '').trim();
  const tag = `[[meta:zone=${zone};quoted=${quoted};date=${date}]]`;
  return clampString(
    cleanNotes ? `${tag} ${cleanNotes}` : tag,
    BOOKING_FIELD_LIMITS.waitlistNotesMax
  );
}

function decodeWaitlistNotes(rawNotes: unknown): {
  notes: string;
  preferred_zone: WaitlistZone;
  quoted_minutes: number;
  date: string | null;
} {
  const text = String(rawNotes || '');
  const match = text.match(WAITLIST_META_REGEX);
  let preferred_zone: WaitlistZone = 'any';
  let quoted_minutes = 20;
  let date: string | null = null;

  if (match) {
    const pairs = match[1].split(';');
    for (const pair of pairs) {
      const [k, v] = pair.split('=');
      if (k === 'zone' && (v === 'any' || v === 'main' || v === 'bar' || v === 'vip' || v === 'terrace')) {
        preferred_zone = v;
      } else if (k === 'quoted') {
        const num = Number(v);
        if (Number.isFinite(num) && num > 0) quoted_minutes = num;
      } else if (k === 'date' && BOOKING_FIELD_LIMITS.datePattern.test(v || '')) {
        date = v;
      }
    }
  }

  return {
    notes: text.replace(WAITLIST_META_REGEX, '').trim(),
    preferred_zone,
    quoted_minutes,
    date,
  };
}

/**
 * Переводит время HH:MM в минуты от начала суток с учётом ночной смены:
 * часы < openHour (например, 00:00–02:00 при openHour=12) считаются продолжением смены (+24ч).
 */
export function timeToServiceMinutes(
  hhmm: string,
  openHour: number = DEFAULT_BOOKING_OPEN_HOUR
): number {
  const normalized = normalizeTimeStr(hhmm);
  const [hh, mm] = normalized.split(':').map(Number);
  const adjustedHour = hh < openHour ? hh + 24 : hh;
  return adjustedHour * 60 + mm;
}

/**
 * Проверяет пересечение двух временных интервалов с учётом ночных часов.
 */
export function hasBookingTimeOverlap(
  aStartTime: string,
  aDurationMinutes: number,
  bStartTime: string,
  bDurationMinutes: number,
  openHour: number = DEFAULT_BOOKING_OPEN_HOUR
): boolean {
  const a0 = timeToServiceMinutes(aStartTime, openHour);
  const a1 = a0 + aDurationMinutes;
  const b0 = timeToServiceMinutes(bStartTime, openHour);
  const b1 = b0 + bDurationMinutes;
  return a0 < b1 && b0 < a1;
}

export function formatBookingEndTime(
  startTime: string,
  durationMinutes: number,
  openHour: number = DEFAULT_BOOKING_OPEN_HOUR
): string {
  const total = timeToServiceMinutes(startTime, openHour) + durationMinutes;
  const norm = ((Math.floor(total) % 1440) + 1440) % 1440;
  const hh = Math.floor(norm / 60);
  const mm = norm % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function mapSettingsRow(row: any, fallbackPointCode: string): BookingSettings {
  const code = String(row?.point_code || fallbackPointCode).trim().toUpperCase();
  const localMeta = readLocalSettingsMeta(code);
  const openHour = clampInt(
    row?.open_hour,
    BOOKING_FIELD_LIMITS.minOpenHour,
    BOOKING_FIELD_LIMITS.maxOpenHour,
    DEFAULT_BOOKING_OPEN_HOUR
  );
  const closeHour = clampInt(
    row?.close_hour,
    openHour + 1,
    BOOKING_FIELD_LIMITS.maxCloseHour,
    Math.max(openHour + 1, DEFAULT_BOOKING_CLOSE_HOUR)
  );

  return {
    id: code,
    point_code: code,
    venue_name: localMeta.venue_name || 'Час Пик · Гастробар',
    city: localMeta.city || 'Москва',
    open_hour: openHour,
    close_hour: closeHour,
    default_duration_minutes: clampInt(
      row?.default_duration_min ?? row?.default_duration_minutes,
      BOOKING_FIELD_LIMITS.minDuration,
      BOOKING_FIELD_LIMITS.maxDuration,
      DEFAULT_BOOKING_DURATION_MINUTES
    ),
    seeded: Boolean(localMeta.seeded),
    updated_at: row?.updated_at,
  };
}

function mapTableRow(row: any): BookingTable {
  return {
    id: String(row.id),
    point_code: String(row.point_code || '').trim().toUpperCase(),
    label: String(row.name || row.label || ''),
    zone: (row.zone || 'main') as TableZone,
    seats: Number(row.seats || 2),
    shape: (row.shape || 'rect') as TableShape,
    pos_x: Number(row.pos_x ?? 50),
    pos_y: Number(row.pos_y ?? 50),
    is_active: true,
    created_at: row.created_at,
  };
}

function mapBookingRow(row: any): Booking {
  const isVip = Boolean(row.is_vip);
  return {
    id: String(row.id),
    point_code: String(row.point_code || '').trim().toUpperCase(),
    table_id: String(row.table_id),
    guest_id: null,
    guest_name: String(row.guest_name || 'Гость'),
    guest_phone: String(row.guest_phone || ''),
    party_size: Number(row.guests_count ?? row.party_size ?? 1),
    date: String(row.booking_date ?? row.date),
    start_time: String(row.start_time || '').slice(0, 5),
    duration_minutes: Number(row.duration_minutes || DEFAULT_BOOKING_DURATION_MINUTES),
    status: (row.status || 'confirmed') as BookingStatus,
    source: (isVip ? 'vip_concierge' : 'phone') as BookingSource,
    deposit: Number(row.deposit || 0),
    notes: String(row.notes || ''),
    is_vip: isVip,
    created_by: row.created_by ?? null,
    created_at: row.created_at,
  };
}

function mapWaitlistRow(row: any): BookingWaitlistEntry {
  const decoded = decodeWaitlistNotes(row.notes);
  const createdDate =
    decoded.date ||
    (typeof row.created_at === 'string' && row.created_at.length >= 10
      ? row.created_at.slice(0, 10)
      : getTodayDateStr());

  return {
    id: String(row.id),
    point_code: String(row.point_code || '').trim().toUpperCase(),
    guest_name: String(row.guest_name || 'Гость'),
    guest_phone: String(row.guest_phone || ''),
    party_size: Number(row.guests_count ?? row.party_size ?? 1),
    preferred_zone: decoded.preferred_zone,
    quoted_minutes: decoded.quoted_minutes,
    date: createdDate,
    status: (row.status || 'waiting') as WaitlistStatus,
    assigned_table_id: null,
    notes: decoded.notes,
    created_at: row.created_at,
  };
}

// ============================================================================
// Настройки точки (booking_settings: point_code, open_hour, close_hour, default_duration_min, updated_at)
// ============================================================================

export async function fetchBookingSettings(pointCode: string): Promise<BookingSettings | null> {
  const code = normalizePointCode(pointCode);
  const { data, error } = await supabase
    .from(TABLE_SETTINGS)
    .select('point_code, open_hour, close_hour, default_duration_min, updated_at')
    .eq('point_code', code)
    .maybeSingle();

  if (error) {
    throw formatSupabaseBookingError('Не удалось загрузить настройки бронирования', error, TABLE_SETTINGS);
  }
  return data ? mapSettingsRow(data, code) : null;
}

export async function ensureBookingSettings(
  pointCode: string,
  defaults?: SaveBookingSettingsInput
): Promise<BookingSettings> {
  const code = normalizePointCode(pointCode);

  if (defaults?.venue_name || defaults?.city) {
    const existingLocal = readLocalSettingsMeta(code);
    writeLocalSettingsMeta(code, {
      venue_name: existingLocal.venue_name || defaults.venue_name,
      city: existingLocal.city || defaults.city,
    });
  }

  const existing = await fetchBookingSettings(code);
  if (existing) return existing;

  const openHour = clampInt(
    defaults?.open_hour,
    BOOKING_FIELD_LIMITS.minOpenHour,
    BOOKING_FIELD_LIMITS.maxOpenHour,
    DEFAULT_BOOKING_OPEN_HOUR
  );
  const closeHour = clampInt(
    defaults?.close_hour,
    openHour + 1,
    BOOKING_FIELD_LIMITS.maxCloseHour,
    Math.max(openHour + 1, DEFAULT_BOOKING_CLOSE_HOUR)
  );
  const defaultDurationMin = clampInt(
    defaults?.default_duration_minutes,
    BOOKING_FIELD_LIMITS.minDuration,
    BOOKING_FIELD_LIMITS.maxDuration,
    DEFAULT_BOOKING_DURATION_MINUTES
  );

  const payload = {
    point_code: code,
    open_hour: openHour,
    close_hour: closeHour,
    default_duration_min: defaultDurationMin,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from(TABLE_SETTINGS)
    .insert(payload)
    .select('point_code, open_hour, close_hour, default_duration_min, updated_at')
    .single();

  if (error) {
    const retry = await fetchBookingSettings(code);
    if (retry) return retry;
    throw formatSupabaseBookingError('Не удалось создать настройки бронирования', error, TABLE_SETTINGS);
  }

  return mapSettingsRow(data, code);
}

export async function saveBookingSettings(
  pointCode: string,
  updates: SaveBookingSettingsInput
): Promise<BookingSettings> {
  const code = normalizePointCode(pointCode);
  const current = await ensureBookingSettings(code);

  if (
    updates.venue_name !== undefined ||
    updates.city !== undefined ||
    updates.seeded !== undefined
  ) {
    writeLocalSettingsMeta(code, {
      ...(updates.venue_name !== undefined
        ? { venue_name: clampString(updates.venue_name, BOOKING_FIELD_LIMITS.venueNameMax) || 'Час Пик · Гастробар' }
        : {}),
      ...(updates.city !== undefined
        ? { city: clampString(updates.city, BOOKING_FIELD_LIMITS.cityMax) }
        : {}),
      ...(updates.seeded !== undefined ? { seeded: Boolean(updates.seeded) } : {}),
    });
  }

  const openHour = clampInt(
    updates.open_hour ?? current.open_hour,
    BOOKING_FIELD_LIMITS.minOpenHour,
    BOOKING_FIELD_LIMITS.maxOpenHour,
    DEFAULT_BOOKING_OPEN_HOUR
  );
  const closeHour = clampInt(
    updates.close_hour ?? current.close_hour,
    openHour + 1,
    BOOKING_FIELD_LIMITS.maxCloseHour,
    Math.max(openHour + 1, DEFAULT_BOOKING_CLOSE_HOUR)
  );
  const defaultDurationMin = clampInt(
    updates.default_duration_minutes ?? current.default_duration_minutes,
    BOOKING_FIELD_LIMITS.minDuration,
    BOOKING_FIELD_LIMITS.maxDuration,
    DEFAULT_BOOKING_DURATION_MINUTES
  );

  const payload = {
    open_hour: openHour,
    close_hour: closeHour,
    default_duration_min: defaultDurationMin,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from(TABLE_SETTINGS)
    .update(payload)
    .eq('point_code', code)
    .select('point_code, open_hour, close_hour, default_duration_min, updated_at')
    .single();

  if (error) {
    throw formatSupabaseBookingError('Не удалось сохранить настройки бронирования', error, TABLE_SETTINGS);
  }

  return mapSettingsRow(data, code);
}

// ============================================================================
// Столы и схема зала (booking_tables: id, point_code, name, zone, seats, shape, pos_x, pos_y, created_at)
// ============================================================================

export async function fetchBookingTables(
  pointCode: string,
  _options?: { activeOnly?: boolean }
): Promise<BookingTable[]> {
  const code = normalizePointCode(pointCode);
  const { data, error } = await supabase
    .from(TABLE_TABLES)
    .select('id, point_code, name, zone, seats, shape, pos_x, pos_y, created_at')
    .eq('point_code', code)
    .order('zone', { ascending: true })
    .order('name', { ascending: true });

  if (error) {
    throw formatSupabaseBookingError('Не удалось загрузить столы', error, TABLE_TABLES);
  }

  return (data || []).map(mapTableRow);
}

export async function createBookingTable(
  pointCode: string,
  input: CreateBookingTableInput
): Promise<BookingTable> {
  const code = normalizePointCode(pointCode);

  const payload = {
    point_code: code,
    name: clampString(input.label, BOOKING_FIELD_LIMITS.tableLabelMax) || 'С-01',
    zone: input.zone,
    seats: clampInt(input.seats, BOOKING_FIELD_LIMITS.minSeats, BOOKING_FIELD_LIMITS.maxSeats, 2),
    shape: input.shape,
    pos_x: clampCoordInt(input.pos_x, 50),
    pos_y: clampCoordInt(input.pos_y, 50),
  };

  const { data, error } = await supabase
    .from(TABLE_TABLES)
    .insert(payload)
    .select('id, point_code, name, zone, seats, shape, pos_x, pos_y, created_at')
    .single();

  if (error) {
    throw formatSupabaseBookingError('Не удалось создать стол', error, TABLE_TABLES);
  }

  return mapTableRow(data);
}

export async function updateBookingTable(
  pointCode: string,
  tableId: string,
  input: UpdateBookingTableInput
): Promise<BookingTable> {
  const code = normalizePointCode(pointCode);
  const payload: Record<string, unknown> = {};

  if (input.label !== undefined) {
    payload.name = clampString(input.label, BOOKING_FIELD_LIMITS.tableLabelMax) || 'С-01';
  }
  if (input.zone !== undefined) payload.zone = input.zone;
  if (input.seats !== undefined) {
    payload.seats = clampInt(
      input.seats,
      BOOKING_FIELD_LIMITS.minSeats,
      BOOKING_FIELD_LIMITS.maxSeats,
      2
    );
  }
  if (input.shape !== undefined) payload.shape = input.shape;
  if (input.pos_x !== undefined) payload.pos_x = clampCoordInt(input.pos_x, 50);
  if (input.pos_y !== undefined) payload.pos_y = clampCoordInt(input.pos_y, 50);

  if (Object.keys(payload).length === 0) {
    const { data, error } = await supabase
      .from(TABLE_TABLES)
      .select('id, point_code, name, zone, seats, shape, pos_x, pos_y, created_at')
      .eq('id', tableId)
      .eq('point_code', code)
      .single();
    if (error) {
      throw formatSupabaseBookingError('Не удалось загрузить стол', error, TABLE_TABLES);
    }
    return mapTableRow(data);
  }

  const { data, error } = await supabase
    .from(TABLE_TABLES)
    .update(payload)
    .eq('id', tableId)
    .eq('point_code', code)
    .select('id, point_code, name, zone, seats, shape, pos_x, pos_y, created_at')
    .single();

  if (error) {
    throw formatSupabaseBookingError('Не удалось обновить параметры стола', error, TABLE_TABLES);
  }

  return mapTableRow(data);
}

export async function updateBookingTablePosition(
  pointCode: string,
  tableId: string,
  posX: number,
  posY: number
): Promise<BookingTable> {
  const code = normalizePointCode(pointCode);
  const { data, error } = await supabase
    .from(TABLE_TABLES)
    .update({
      pos_x: clampCoordInt(posX, 50),
      pos_y: clampCoordInt(posY, 50),
    })
    .eq('id', tableId)
    .eq('point_code', code)
    .select('id, point_code, name, zone, seats, shape, pos_x, pos_y, created_at')
    .single();

  if (error) {
    throw formatSupabaseBookingError('Не удалось обновить координаты стола', error, TABLE_TABLES);
  }

  return mapTableRow(data);
}

export async function deleteBookingTable(pointCode: string, tableId: string): Promise<void> {
  const code = normalizePointCode(pointCode);
  const { error } = await supabase
    .from(TABLE_TABLES)
    .delete()
    .eq('id', tableId)
    .eq('point_code', code);

  if (error) {
    throw formatSupabaseBookingError('Не удалось удалить стол', error, TABLE_TABLES);
  }
}

// ============================================================================
// Бронирования (bookings: id, point_code, table_id, guest_name, guest_phone, guests_count, booking_date, start_time, duration_minutes, status, deposit, notes, is_vip, created_by, created_at)
// ============================================================================

const BOOKING_SELECT =
  'id, point_code, table_id, guest_name, guest_phone, guests_count, booking_date, start_time, duration_minutes, status, deposit, notes, is_vip, created_by, created_at';

export async function fetchBookingsByDate(pointCode: string, date: string): Promise<Booking[]> {
  const code = normalizePointCode(pointCode);
  const validDate = assertValidDateStr(date);

  const { data, error } = await supabase
    .from(TABLE_BOOKINGS)
    .select(BOOKING_SELECT)
    .eq('point_code', code)
    .eq('booking_date', validDate)
    .order('start_time', { ascending: true });

  if (error) {
    throw formatSupabaseBookingError('Не удалось загрузить брони за дату', error, TABLE_BOOKINGS);
  }

  return (data || []).map(mapBookingRow);
}

/**
 * Загружает брони за месяц в формате YYYY-MM (например, "2026-12").
 */
export async function fetchBookingsByMonth(
  pointCode: string,
  yearMonth: string
): Promise<Booking[]> {
  const code = normalizePointCode(pointCode);
  const trimmed = String(yearMonth || '').trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    throw new Error('Неверный формат месяца. Ожидается YYYY-MM.');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error('Некорректный номер месяца (01–12).');
  }

  const startDate = `${match[1]}-${match[2]}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const endDate = `${match[1]}-${match[2]}-${String(lastDay).padStart(2, '0')}`;

  const { data, error } = await supabase
    .from(TABLE_BOOKINGS)
    .select(BOOKING_SELECT)
    .eq('point_code', code)
    .gte('booking_date', startDate)
    .lte('booking_date', endDate)
    .order('booking_date', { ascending: true })
    .order('start_time', { ascending: true });

  if (error) {
    throw formatSupabaseBookingError('Не удалось загрузить брони за месяц', error, TABLE_BOOKINGS);
  }

  return (data || []).map(mapBookingRow);
}

/**
 * Загружает последние брони по точке (для базы гостей и VIP).
 */
export async function fetchBookingsByPoint(
  pointCode: string,
  maxRows = 300
): Promise<Booking[]> {
  const code = normalizePointCode(pointCode);
  const { data, error } = await supabase
    .from(TABLE_BOOKINGS)
    .select(BOOKING_SELECT)
    .eq('point_code', code)
    .order('booking_date', { ascending: false })
    .order('start_time', { ascending: false })
    .limit(maxRows);

  if (error) {
    throw formatSupabaseBookingError('Не удалось загрузить историю броней точки', error, TABLE_BOOKINGS);
  }

  return (data || []).map(mapBookingRow);
}

async function resolvePointOpenHour(pointCode: string, explicitOpenHour?: number): Promise<number> {
  if (explicitOpenHour !== undefined) {
    return clampInt(
      explicitOpenHour,
      BOOKING_FIELD_LIMITS.minOpenHour,
      BOOKING_FIELD_LIMITS.maxOpenHour,
      DEFAULT_BOOKING_OPEN_HOUR
    );
  }
  try {
    const settings = await fetchBookingSettings(pointCode);
    return settings?.open_hour ?? DEFAULT_BOOKING_OPEN_HOUR;
  } catch {
    return DEFAULT_BOOKING_OPEN_HOUR;
  }
}

/**
 * Проверяет пересечение времени по выбранному столу (table_id) на заданную дату.
 * Отменённые, завершённые и неявки (cancelled, completed, no_show) не блокируют стол.
 */
export async function checkTableBookingOverlap(
  pointCode: string,
  params: BookingOverlapCheckParams
): Promise<BookingOverlapCheckResult> {
  const code = normalizePointCode(pointCode);
  const validDate = assertValidDateStr(params.date);
  const startTime = normalizeTimeStr(params.start_time);
  const durationMinutes = clampInt(
    params.duration_minutes,
    BOOKING_FIELD_LIMITS.minDuration,
    BOOKING_FIELD_LIMITS.maxDuration,
    DEFAULT_BOOKING_DURATION_MINUTES
  );

  const openHour = await resolvePointOpenHour(code, params.open_hour);

  const { data, error } = await supabase
    .from(TABLE_BOOKINGS)
    .select(BOOKING_SELECT)
    .eq('point_code', code)
    .eq('table_id', params.table_id)
    .eq('booking_date', validDate)
    .in('status', [...ACTIVE_BOOKING_STATUSES]);

  if (error) {
    throw formatSupabaseBookingError('Не удалось проверить занятость стола', error, TABLE_BOOKINGS);
  }

  const existing = (data || [])
    .map(mapBookingRow)
    .filter((b) => (params.exclude_booking_id ? b.id !== params.exclude_booking_id : true));

  const conflict =
    existing.find((b) =>
      hasBookingTimeOverlap(
        startTime,
        durationMinutes,
        b.start_time,
        b.duration_minutes,
        openHour
      )
    ) || null;

  return {
    hasOverlap: Boolean(conflict),
    conflictingBooking: conflict,
  };
}

export async function createBooking(
  pointCode: string,
  input: CreateBookingInput
): Promise<Booking> {
  const code = normalizePointCode(pointCode);
  if (!input.table_id) {
    throw new Error('Выберите стол для бронирования.');
  }

  const validDate = assertValidDateStr(input.date);
  const startTime = normalizeTimeStr(input.start_time);
  const durationMinutes = clampInt(
    input.duration_minutes,
    BOOKING_FIELD_LIMITS.minDuration,
    BOOKING_FIELD_LIMITS.maxDuration,
    DEFAULT_BOOKING_DURATION_MINUTES
  );
  const status: BookingStatus = input.status || 'confirmed';

  if (ACTIVE_STATUS_SET.has(status)) {
    const overlap = await checkTableBookingOverlap(code, {
      table_id: input.table_id,
      date: validDate,
      start_time: startTime,
      duration_minutes: durationMinutes,
    });
    if (overlap.hasOverlap && overlap.conflictingBooking) {
      const c = overlap.conflictingBooking;
      throw new Error(
        `Стол уже занят в это время: ${c.guest_name} (${c.start_time}, ${c.duration_minutes} мин)`
      );
    }
  }

  const isVip = Boolean(input.is_vip ?? input.source === 'vip_concierge');

  const payload = {
    point_code: code,
    table_id: input.table_id,
    guest_name: clampString(input.guest_name, BOOKING_FIELD_LIMITS.guestNameMax) || 'Гость',
    guest_phone: clampString(input.guest_phone, BOOKING_FIELD_LIMITS.phoneMax) || '+7 900 000-00-00',
    guests_count: clampInt(
      input.party_size,
      BOOKING_FIELD_LIMITS.minParty,
      BOOKING_FIELD_LIMITS.maxParty,
      2
    ),
    booking_date: validDate,
    start_time: startTime,
    duration_minutes: durationMinutes,
    status,
    deposit: Math.max(0, Math.min(BOOKING_FIELD_LIMITS.maxDeposit, Math.round(Number(input.deposit) || 0))),
    notes: clampString(input.notes, BOOKING_FIELD_LIMITS.notesMax),
    is_vip: isVip,
    ...(input.created_by ? { created_by: String(input.created_by) } : {}),
  };

  const { data, error } = await supabase
    .from(TABLE_BOOKINGS)
    .insert(payload)
    .select(BOOKING_SELECT)
    .single();

  if (error) {
    throw formatSupabaseBookingError('Не удалось создать бронь', error, TABLE_BOOKINGS);
  }

  return mapBookingRow(data);
}

export async function updateBooking(
  pointCode: string,
  bookingId: string,
  input: UpdateBookingInput
): Promise<Booking> {
  const code = normalizePointCode(pointCode);

  const { data: existingRow, error: fetchError } = await supabase
    .from(TABLE_BOOKINGS)
    .select(BOOKING_SELECT)
    .eq('id', bookingId)
    .eq('point_code', code)
    .maybeSingle();

  if (fetchError) {
    throw formatSupabaseBookingError('Не удалось загрузить бронь для обновления', fetchError, TABLE_BOOKINGS);
  }
  if (!existingRow) {
    throw new Error('Бронь не найдена на выбранной точке.');
  }

  const current = mapBookingRow(existingRow);
  const nextTableId = input.table_id !== undefined ? input.table_id : current.table_id;
  const nextDate = input.date !== undefined ? assertValidDateStr(input.date) : current.date;
  const nextStartTime =
    input.start_time !== undefined ? normalizeTimeStr(input.start_time) : current.start_time;
  const nextDuration =
    input.duration_minutes !== undefined
      ? clampInt(
          input.duration_minutes,
          BOOKING_FIELD_LIMITS.minDuration,
          BOOKING_FIELD_LIMITS.maxDuration,
          current.duration_minutes
        )
      : current.duration_minutes;
  const nextStatus = input.status !== undefined ? input.status : current.status;

  if (ACTIVE_STATUS_SET.has(nextStatus)) {
    const overlap = await checkTableBookingOverlap(code, {
      table_id: nextTableId,
      date: nextDate,
      start_time: nextStartTime,
      duration_minutes: nextDuration,
      exclude_booking_id: bookingId,
    });
    if (overlap.hasOverlap && overlap.conflictingBooking) {
      const c = overlap.conflictingBooking;
      throw new Error(
        `Стол уже занят в это время: ${c.guest_name} (${c.start_time}, ${c.duration_minutes} мин)`
      );
    }
  }

  const payload: Record<string, unknown> = {
    table_id: nextTableId,
    booking_date: nextDate,
    start_time: nextStartTime,
    duration_minutes: nextDuration,
    status: nextStatus,
  };

  if (input.guest_name !== undefined) {
    payload.guest_name = clampString(input.guest_name, BOOKING_FIELD_LIMITS.guestNameMax) || 'Гость';
  }
  if (input.guest_phone !== undefined) {
    payload.guest_phone = clampString(input.guest_phone, BOOKING_FIELD_LIMITS.phoneMax);
  }
  if (input.party_size !== undefined) {
    payload.guests_count = clampInt(
      input.party_size,
      BOOKING_FIELD_LIMITS.minParty,
      BOOKING_FIELD_LIMITS.maxParty,
      current.party_size
    );
  }
  if (input.is_vip !== undefined || input.source !== undefined) {
    payload.is_vip = Boolean(input.is_vip ?? input.source === 'vip_concierge');
  }
  if (input.deposit !== undefined) {
    payload.deposit = Math.max(
      0,
      Math.min(BOOKING_FIELD_LIMITS.maxDeposit, Math.round(Number(input.deposit) || 0))
    );
  }
  if (input.notes !== undefined) {
    payload.notes = clampString(input.notes, BOOKING_FIELD_LIMITS.notesMax);
  }

  const { data, error } = await supabase
    .from(TABLE_BOOKINGS)
    .update(payload)
    .eq('id', bookingId)
    .eq('point_code', code)
    .select(BOOKING_SELECT)
    .single();

  if (error) {
    throw formatSupabaseBookingError('Не удалось обновить бронь', error, TABLE_BOOKINGS);
  }

  return mapBookingRow(data);
}

export async function updateBookingStatus(
  pointCode: string,
  bookingId: string,
  status: BookingStatus,
  tableId?: string
): Promise<Booking> {
  return updateBooking(pointCode, bookingId, {
    status,
    ...(tableId ? { table_id: tableId } : {}),
  });
}

export async function deleteBooking(pointCode: string, bookingId: string): Promise<void> {
  const code = normalizePointCode(pointCode);
  const { error } = await supabase
    .from(TABLE_BOOKINGS)
    .delete()
    .eq('id', bookingId)
    .eq('point_code', code);

  if (error) {
    throw formatSupabaseBookingError('Не удалось удалить бронь', error, TABLE_BOOKINGS);
  }
}

// ============================================================================
// Лист ожидания (booking_waitlist: id, point_code, guest_name, guest_phone, guests_count, notes, status, created_at)
// ============================================================================

const WAITLIST_SELECT =
  'id, point_code, guest_name, guest_phone, guests_count, notes, status, created_at';

export async function fetchBookingWaitlist(
  pointCode: string,
  date?: string
): Promise<BookingWaitlistEntry[]> {
  const code = normalizePointCode(pointCode);
  const validDate = date ? assertValidDateStr(date) : null;

  const { data, error } = await supabase
    .from(TABLE_WAITLIST)
    .select(WAITLIST_SELECT)
    .eq('point_code', code)
    .order('created_at', { ascending: true });

  if (error) {
    throw formatSupabaseBookingError('Не удалось загрузить лист ожидания', error, TABLE_WAITLIST);
  }

  const list = (data || []).map(mapWaitlistRow);
  if (!validDate) return list;
  return list.filter((entry) => entry.date === validDate || entry.status === 'waiting');
}

export async function createWaitlistEntry(
  pointCode: string,
  input: CreateBookingWaitlistInput
): Promise<BookingWaitlistEntry> {
  const code = normalizePointCode(pointCode);
  const validDate = assertValidDateStr(input.date);

  const payload = {
    point_code: code,
    guest_name: clampString(input.guest_name, BOOKING_FIELD_LIMITS.guestNameMax) || 'Гость',
    guest_phone: clampString(input.guest_phone, BOOKING_FIELD_LIMITS.phoneMax) || '+7 900 000-00-00',
    guests_count: clampInt(
      input.party_size,
      BOOKING_FIELD_LIMITS.minParty,
      BOOKING_FIELD_LIMITS.maxParty,
      2
    ),
    status: 'waiting' as WaitlistStatus,
    notes: encodeWaitlistNotes(input.notes || '', {
      zone: input.preferred_zone || 'any',
      quoted: clampInt(
        input.quoted_minutes,
        BOOKING_FIELD_LIMITS.minWaitlistQuotedMinutes,
        BOOKING_FIELD_LIMITS.maxWaitlistQuotedMinutes,
        20
      ),
      date: validDate,
    }),
  };

  const { data, error } = await supabase
    .from(TABLE_WAITLIST)
    .insert(payload)
    .select(WAITLIST_SELECT)
    .single();

  if (error) {
    throw formatSupabaseBookingError('Не удалось добавить гостя в лист ожидания', error, TABLE_WAITLIST);
  }

  return mapWaitlistRow(data);
}

export async function updateWaitlistEntry(
  pointCode: string,
  entryId: string,
  input: UpdateBookingWaitlistInput
): Promise<BookingWaitlistEntry> {
  const code = normalizePointCode(pointCode);
  const payload: Record<string, unknown> = {};

  if (input.guest_name !== undefined) {
    payload.guest_name = clampString(input.guest_name, BOOKING_FIELD_LIMITS.guestNameMax) || 'Гость';
  }
  if (input.guest_phone !== undefined) {
    payload.guest_phone = clampString(input.guest_phone, BOOKING_FIELD_LIMITS.phoneMax);
  }
  if (input.party_size !== undefined) {
    payload.guests_count = clampInt(
      input.party_size,
      BOOKING_FIELD_LIMITS.minParty,
      BOOKING_FIELD_LIMITS.maxParty,
      2
    );
  }
  if (input.status !== undefined) payload.status = input.status;

  if (
    input.notes !== undefined ||
    input.preferred_zone !== undefined ||
    input.quoted_minutes !== undefined ||
    input.date !== undefined
  ) {
    const { data: currentRow } = await supabase
      .from(TABLE_WAITLIST)
      .select(WAITLIST_SELECT)
      .eq('id', entryId)
      .eq('point_code', code)
      .maybeSingle();
    const current = currentRow ? mapWaitlistRow(currentRow) : null;
    payload.notes = encodeWaitlistNotes(input.notes ?? current?.notes ?? '', {
      zone: input.preferred_zone ?? current?.preferred_zone ?? 'any',
      quoted: input.quoted_minutes ?? current?.quoted_minutes ?? 20,
      date: input.date ? assertValidDateStr(input.date) : current?.date ?? getTodayDateStr(),
    });
  }

  const { data, error } = await supabase
    .from(TABLE_WAITLIST)
    .update(payload)
    .eq('id', entryId)
    .eq('point_code', code)
    .select(WAITLIST_SELECT)
    .single();

  if (error) {
    throw formatSupabaseBookingError('Не удалось обновить запись листа ожидания', error, TABLE_WAITLIST);
  }

  return mapWaitlistRow(data);
}

export async function updateWaitlistStatus(
  pointCode: string,
  entryId: string,
  status: WaitlistStatus,
  _assignedTableId?: string | null
): Promise<BookingWaitlistEntry> {
  return updateWaitlistEntry(pointCode, entryId, { status });
}

export async function seatWaitlistEntry(
  pointCode: string,
  input: SeatWaitlistEntryInput
): Promise<{ booking: Booking; waitlistEntry: BookingWaitlistEntry }> {
  const code = normalizePointCode(pointCode);

  const { data: entryRow, error: entryError } = await supabase
    .from(TABLE_WAITLIST)
    .select(WAITLIST_SELECT)
    .eq('id', input.entry_id)
    .eq('point_code', code)
    .maybeSingle();

  if (entryError) {
    throw formatSupabaseBookingError('Не удалось загрузить запись листа ожидания', entryError, TABLE_WAITLIST);
  }
  if (!entryRow) {
    throw new Error('Запись в листе ожидания не найдена.');
  }

  const entry = mapWaitlistRow(entryRow);
  const settings = await fetchBookingSettings(code);
  const durationMinutes = clampInt(
    input.duration_minutes ?? settings?.default_duration_minutes,
    BOOKING_FIELD_LIMITS.minDuration,
    BOOKING_FIELD_LIMITS.maxDuration,
    DEFAULT_BOOKING_DURATION_MINUTES
  );

  const booking = await createBooking(code, {
    table_id: input.table_id,
    guest_name: entry.guest_name,
    guest_phone: entry.guest_phone,
    party_size: entry.party_size,
    date: entry.date,
    start_time: input.start_time,
    duration_minutes: durationMinutes,
    status: 'seated',
    source: 'walk_in',
    deposit: 0,
    notes: input.notes
      ? input.notes
      : entry.notes
        ? `Лист ожидания: ${entry.notes}`
        : 'Посадка из листа ожидания',
  });

  const waitlistEntry = await updateWaitlistStatus(code, entry.id, 'seated', input.table_id);
  return { booking, waitlistEntry };
}

export async function deleteWaitlistEntry(pointCode: string, entryId: string): Promise<void> {
  const code = normalizePointCode(pointCode);
  const { error } = await supabase
    .from(TABLE_WAITLIST)
    .delete()
    .eq('id', entryId)
    .eq('point_code', code);

  if (error) {
    throw formatSupabaseBookingError('Не удалось удалить запись из листа ожидания', error, TABLE_WAITLIST);
  }
}

// ============================================================================
// Демо-инициализация данных для пустой точки (seedBookingDemoData)
// ============================================================================

const DEMO_TABLES_TEMPLATE: Array<Omit<CreateBookingTableInput, 'is_active'>> = [
  { label: 'С-01', zone: 'main', seats: 2, shape: 'round', pos_x: 14, pos_y: 24 },
  { label: 'С-02', zone: 'main', seats: 2, shape: 'round', pos_x: 14, pos_y: 54 },
  { label: 'С-03', zone: 'main', seats: 4, shape: 'rect', pos_x: 32, pos_y: 24 },
  { label: 'С-04', zone: 'main', seats: 4, shape: 'rect', pos_x: 32, pos_y: 54 },
  { label: 'С-05', zone: 'main', seats: 6, shape: 'booth', pos_x: 52, pos_y: 38 },
  { label: 'Б-01', zone: 'bar', seats: 2, shape: 'bar_stool', pos_x: 74, pos_y: 18 },
  { label: 'Б-02', zone: 'bar', seats: 2, shape: 'bar_stool', pos_x: 86, pos_y: 18 },
  { label: 'Б-03', zone: 'bar', seats: 2, shape: 'bar_stool', pos_x: 74, pos_y: 36 },
  { label: 'VIP-1', zone: 'vip', seats: 8, shape: 'booth', pos_x: 78, pos_y: 70 },
  { label: 'VIP-2', zone: 'vip', seats: 6, shape: 'rect', pos_x: 54, pos_y: 74 },
  { label: 'Т-01', zone: 'terrace', seats: 4, shape: 'round', pos_x: 18, pos_y: 82 },
  { label: 'Т-02', zone: 'terrace', seats: 4, shape: 'round', pos_x: 36, pos_y: 82 },
];

/**
 * Заполняет точку демо-столами и тестовой бронью, только если на точке ещё нет столов.
 */
export async function seedBookingDemoData(
  pointCode: string,
  dateStr?: string
): Promise<SeedBookingDemoResult> {
  const code = normalizePointCode(pointCode);
  const targetDate = dateStr ? assertValidDateStr(dateStr) : getTodayDateStr();
  const settings = await ensureBookingSettings(code);

  const existingTables = await fetchBookingTables(code);
  if (existingTables.length > 0) {
    const existingBookings = await fetchBookingsByDate(code, targetDate);
    return {
      seeded: false,
      settings,
      tablesCount: existingTables.length,
      bookingsCount: existingBookings.length,
    };
  }

  const tablesPayload = DEMO_TABLES_TEMPLATE.map((t) => ({
    point_code: code,
    name: t.label,
    zone: t.zone,
    seats: t.seats,
    shape: t.shape,
    pos_x: t.pos_x,
    pos_y: t.pos_y,
  }));

  const { data: insertedTables, error: tablesError } = await supabase
    .from(TABLE_TABLES)
    .insert(tablesPayload)
    .select('id, point_code, name, zone, seats, shape, pos_x, pos_y, created_at');

  if (tablesError) {
    throw formatSupabaseBookingError('Не удалось создать демо-столы', tablesError, TABLE_TABLES);
  }

  const createdTables = (insertedTables || []).map(mapTableRow);
  const sampleTable =
    createdTables.find((t) => t.label === 'С-03') || createdTables[0] || null;

  let createdBookingsCount = 0;

  if (sampleTable) {
    const { count: existingBookingsCount, error: countErr } = await supabase
      .from(TABLE_BOOKINGS)
      .select('id', { count: 'exact', head: true })
      .eq('point_code', code);

    if (!countErr && (existingBookingsCount ?? 0) === 0) {
      await createBooking(code, {
        table_id: sampleTable.id,
        guest_name: 'Дмитрий Кравцов',
        guest_phone: '+7 903 219-88-10',
        party_size: Math.min(sampleTable.seats, 3),
        date: targetDate,
        start_time: '19:00',
        duration_minutes: settings.default_duration_minutes,
        status: 'confirmed',
        source: 'phone',
        deposit: 0,
        notes: 'Тестовая бронь (демо)',
        is_vip: false,
      });
      createdBookingsCount = 1;
    }
  }

  const updatedSettings = await saveBookingSettings(code, { seeded: true });

  return {
    seeded: true,
    settings: updatedSettings,
    tablesCount: createdTables.length,
    bookingsCount: createdBookingsCount,
  };
}
