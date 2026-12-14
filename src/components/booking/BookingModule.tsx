import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Loader2,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Store,
  Users,
  X,
} from 'lucide-react';
import type { User } from '../../types';
import {
  DEFAULT_BOOKING_CLOSE_HOUR,
  DEFAULT_BOOKING_DURATION_MINUTES,
  DEFAULT_BOOKING_OPEN_HOUR,
  type Booking,
  type BookingSettings,
  type BookingStatus,
  type BookingTable,
  type BookingWaitlistEntry,
  type CreateBookingTableInput,
  type CreateBookingWaitlistInput,
  type SaveBookingSettingsInput,
  type UpdateBookingTableInput,
} from '../../types/booking';
import {
  createBooking,
  createBookingTable,
  createWaitlistEntry,
  deleteBooking,
  deleteBookingTable,
  ensureBookingSettings,
  fetchBookingsByDate,
  fetchBookingsByMonth,
  fetchBookingsByPoint,
  fetchBookingTables,
  fetchBookingWaitlist,
  saveBookingSettings,
  seatWaitlistEntry,
  seedBookingDemoData,
  updateBooking,
  updateBookingStatus,
  updateBookingTable,
  updateBookingTablePosition,
  updateWaitlistStatus,
} from '../../services/bookingService';
import { triggerHaptic } from '../../lib/telegram';
import {
  getOrInitSectionLastSeen,
  isSameActorName,
  markSectionSeen,
} from '../../services/unreadIndicatorsService';
import { CalendarBookingsView } from './CalendarBookingsView';
import { FloorPlanView } from './FloorPlanView';
import { TimelineView } from './TimelineView';
import { GuestsView } from './GuestsView';
import { VenueSettingsView } from './VenueSettingsView';
import { BookingModal, type BookingModalSavePayload } from './BookingModal';
import { InspectorDrawer } from './InspectorDrawer';
import {
  computeTableLiveState,
  formatRussianDate,
  getCurrentRoundedTime,
  getTodayDateStr,
  loadSavedBookingGuests,
  mergeBookingsIntoGuests,
  normalizeGuestPhoneKey,
  saveBookingGuestsToStorage,
  shiftDateStr,
  type BookingGuestProfile,
} from './bookingUtils';

type BookingTab = 'calendar' | 'floor' | 'timeline' | 'guests' | 'settings';

interface BookingModuleProps {
  currentUser: User | null;
  pointCode?: string;
  initialDate?: string | null;
  initialBookingId?: string | null;
  onBack: () => void;
}

export const BookingModule: React.FC<BookingModuleProps> = ({
  currentUser,
  pointCode,
  initialDate,
  initialBookingId,
  onBack,
}) => {
  const resolvedPointCode = String(
    pointCode ||
      (currentUser as (User & { point_code?: string }) | null)?.point_code ||
      currentUser?.workplace_code ||
      currentUser?.raw_point_code ||
      ''
  )
    .trim()
    .toUpperCase();

  const [activeTab, setActiveTab] = useState<BookingTab>('calendar');
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate)
      ? initialDate
      : getTodayDateStr()
  );
  const [selectedTime, setSelectedTime] = useState<string>('19:30');

  const [settings, setSettings] = useState<BookingSettings | null>(null);
  const [tables, setTables] = useState<BookingTable[]>([]);
  const [monthBookings, setMonthBookings] = useState<Booking[]>([]);
  const [bookingsForDate, setBookingsForDate] = useState<Booking[]>([]);
  const [waitlistForDate, setWaitlistForDate] = useState<BookingWaitlistEntry[]>([]);
  const [pointBookingsHistory, setPointBookingsHistory] = useState<Booking[]>([]);
  const [savedGuestProfiles, setSavedGuestProfiles] = useState<BookingGuestProfile[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [inspectedTable, setInspectedTable] = useState<BookingTable | null>(null);
  const [inspectedBooking, setInspectedBooking] = useState<Booking | null>(null);

  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [modalPrefillTableId, setModalPrefillTableId] = useState<string | undefined>();
  const [modalPrefillTime, setModalPrefillTime] = useState<string | undefined>();
  const [modalPrefillGuest, setModalPrefillGuest] = useState<BookingGuestProfile | null>(null);

  const entrySeenMsRef = useRef<number>(0);
  const [dismissedBookingIds, setDismissedBookingIds] = useState<Set<string>>(() => new Set());

  const selectedMonth = selectedDate.slice(0, 7);

  const openHour = settings?.open_hour ?? DEFAULT_BOOKING_OPEN_HOUR;
  const closeHour = settings?.close_hour ?? DEFAULT_BOOKING_CLOSE_HOUR;
  const defaultDuration = settings?.default_duration_minutes ?? DEFAULT_BOOKING_DURATION_MINUTES;

  useEffect(() => {
    setSettings(null);
    setTables([]);
    setMonthBookings([]);
    setBookingsForDate([]);
    setWaitlistForDate([]);
    setPointBookingsHistory([]);
    setInspectedTable(null);
    setInspectedBooking(null);
    setDismissedBookingIds(new Set());
    if (!resolvedPointCode) {
      setSavedGuestProfiles([]);
      setLoading(false);
      return;
    }
    const prevSeenIso = getOrInitSectionLastSeen(resolvedPointCode, 'bookings');
    entrySeenMsRef.current = Date.parse(prevSeenIso) || 0;
    markSectionSeen(resolvedPointCode, 'bookings');
    setLoading(true);
    setSavedGuestProfiles(loadSavedBookingGuests(resolvedPointCode));
  }, [resolvedPointCode]);

  const loadAllBookingData = useCallback(
    async (isManualRefresh = false) => {
      if (!resolvedPointCode) {
        setLoading(false);
        return;
      }
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading((prev) => prev);
      }
      setErrorMsg(null);

      try {
        const [ensuredSettings, loadedTables, loadedMonth, loadedDay, loadedWaitlist, loadedHistory] =
          await Promise.all([
            ensureBookingSettings(resolvedPointCode, {
              venue_name: currentUser?.workplace_name || 'Час Пик · Гастробар',
            }),
            fetchBookingTables(resolvedPointCode),
            fetchBookingsByMonth(resolvedPointCode, selectedMonth),
            fetchBookingsByDate(resolvedPointCode, selectedDate),
            fetchBookingWaitlist(resolvedPointCode, selectedDate),
            fetchBookingsByPoint(resolvedPointCode, 300),
          ]);

        setSettings(ensuredSettings);
        setTables(loadedTables);
        setMonthBookings(loadedMonth);
        setBookingsForDate(loadedDay);
        setWaitlistForDate(loadedWaitlist);
        setPointBookingsHistory(loadedHistory);

        setSelectedTime((prev) =>
          prev || getCurrentRoundedTime(ensuredSettings.open_hour, ensuredSettings.close_hour)
        );
      } catch (err: any) {
        setErrorMsg(err?.message || 'Не удалось загрузить данные бронирования');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [resolvedPointCode, selectedMonth, selectedDate, currentUser?.workplace_name]
  );

  useEffect(() => {
    void loadAllBookingData(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedPointCode, selectedMonth, selectedDate]);

  useEffect(() => {
    if (settings) {
      setSelectedTime(getCurrentRoundedTime(settings.open_hour, settings.close_hour));
    }
  }, [settings?.open_hour, settings?.close_hour]);

  const handledInitialBookingRef = useRef<string | null>(null);
  useEffect(() => {
    if (initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate)) {
      setSelectedDate(initialDate);
    }
  }, [initialDate]);

  useEffect(() => {
    if (!initialBookingId) {
      handledInitialBookingRef.current = null;
      return;
    }
    if (handledInitialBookingRef.current === initialBookingId) return;
    const match =
      bookingsForDate.find((b) => b.id === initialBookingId) ||
      monthBookings.find((b) => b.id === initialBookingId) ||
      pointBookingsHistory.find((b) => b.id === initialBookingId);
    if (match) {
      handledInitialBookingRef.current = initialBookingId;
      if (match.date && match.date !== selectedDate) {
        setSelectedDate(match.date);
      }
      setInspectedBooking(match);
      setInspectedTable(tables.find((t) => t.id === match.table_id) || null);
      setDismissedBookingIds((prev) => new Set([...prev, match.id]));
      if (resolvedPointCode) markSectionSeen(resolvedPointCode, 'bookings');
    }
  }, [initialBookingId, bookingsForDate, monthBookings, pointBookingsHistory, tables, selectedDate]);

  const guests = useMemo(
    () =>
      resolvedPointCode
        ? mergeBookingsIntoGuests(resolvedPointCode, pointBookingsHistory, savedGuestProfiles)
        : [],
    [resolvedPointCode, pointBookingsHistory, savedGuestProfiles]
  );

  const syncedInspectedBooking = useMemo(() => {
    if (!inspectedBooking) return null;
    return (
      bookingsForDate.find((b) => b.id === inspectedBooking.id) ||
      monthBookings.find((b) => b.id === inspectedBooking.id) ||
      null
    );
  }, [inspectedBooking, bookingsForDate, monthBookings]);

  const syncedInspectedTable = useMemo(() => {
    if (!inspectedTable) return null;
    return tables.find((t) => t.id === inspectedTable.id) || null;
  }, [inspectedTable, tables]);

  const openNewBookingModal = (
    prefillTableId?: string,
    prefillTime?: string,
    prefillGuest?: BookingGuestProfile | null
  ) => {
    triggerHaptic('light');
    setEditingBooking(null);
    setModalPrefillTableId(prefillTableId);
    setModalPrefillTime(prefillTime || selectedTime);
    setModalPrefillGuest(prefillGuest || null);
    setBookingModalOpen(true);
  };

  const refreshBookingsAndWaitlist = async (targetDate = selectedDate) => {
    if (!resolvedPointCode) return;
    const targetMonth = targetDate.slice(0, 7);
    const [loadedMonth, loadedDay, loadedWaitlist, loadedHistory] = await Promise.all([
      fetchBookingsByMonth(resolvedPointCode, targetMonth),
      fetchBookingsByDate(resolvedPointCode, targetDate),
      fetchBookingWaitlist(resolvedPointCode, targetDate),
      fetchBookingsByPoint(resolvedPointCode, 300),
    ]);
    setMonthBookings(loadedMonth);
    setBookingsForDate(loadedDay);
    setWaitlistForDate(loadedWaitlist);
    setPointBookingsHistory(loadedHistory);
  };

  const handleSaveBooking = async (payload: BookingModalSavePayload) => {
    if (!resolvedPointCode) return;
    setErrorMsg(null);
    if (payload.id) {
      await updateBooking(resolvedPointCode, payload.id, {
        table_id: payload.table_id,
        guest_id: payload.guest_id,
        guest_name: payload.guest_name,
        guest_phone: payload.guest_phone,
        party_size: payload.party_size,
        date: payload.date,
        start_time: payload.start_time,
        duration_minutes: payload.duration_minutes,
        source: payload.source,
        deposit: payload.deposit,
        notes: payload.notes,
        is_vip: payload.source === 'vip_concierge',
      });
    } else {
      await createBooking(resolvedPointCode, {
        table_id: payload.table_id,
        guest_id: payload.guest_id,
        guest_name: payload.guest_name,
        guest_phone: payload.guest_phone,
        party_size: payload.party_size,
        date: payload.date,
        start_time: payload.start_time,
        duration_minutes: payload.duration_minutes,
        source: payload.source,
        deposit: payload.deposit,
        notes: payload.notes,
        is_vip: payload.source === 'vip_concierge',
        created_by: currentUser?.id || currentUser?.name || null,
      });
    }
    triggerHaptic('success');
    if (payload.id) {
      setDismissedBookingIds((prev) => new Set([...prev, payload.id!]));
    }
    markSectionSeen(resolvedPointCode, 'bookings');
    if (payload.date !== selectedDate) {
      setSelectedDate(payload.date);
    } else {
      await refreshBookingsAndWaitlist(payload.date);
    }
  };

  const handleStatusChange = async (bookingId: string, status: BookingStatus) => {
    if (!resolvedPointCode) return;
    try {
      setErrorMsg(null);
      await updateBookingStatus(resolvedPointCode, bookingId, status);
      setDismissedBookingIds((prev) => new Set([...prev, bookingId]));
      markSectionSeen(resolvedPointCode, 'bookings');
      triggerHaptic('success');
      await refreshBookingsAndWaitlist();
    } catch (err: any) {
      triggerHaptic('error');
      setErrorMsg(err?.message || 'Не удалось обновить статус брони');
    }
  };

  const handleDeleteBooking = async (bookingId: string) => {
    if (!resolvedPointCode) return;
    try {
      setErrorMsg(null);
      await deleteBooking(resolvedPointCode, bookingId);
      if (inspectedBooking?.id === bookingId) {
        setInspectedBooking(null);
      }
      triggerHaptic('success');
      await refreshBookingsAndWaitlist();
    } catch (err: any) {
      triggerHaptic('error');
      setErrorMsg(err?.message || 'Не удалось удалить бронь');
    }
  };

  const handleAddWaitlist = async (input: CreateBookingWaitlistInput) => {
    if (!resolvedPointCode) return;
    try {
      setErrorMsg(null);
      await createWaitlistEntry(resolvedPointCode, input);
      triggerHaptic('success');
      const loadedWaitlist = await fetchBookingWaitlist(resolvedPointCode, selectedDate);
      setWaitlistForDate(loadedWaitlist);
    } catch (err: any) {
      triggerHaptic('error');
      setErrorMsg(err?.message || 'Не удалось добавить в лист ожидания');
      throw err;
    }
  };

  const handleSeatWaitlist = async (
    entry: BookingWaitlistEntry,
    table: BookingTable,
    startTime: string
  ) => {
    if (!resolvedPointCode) return;
    try {
      setErrorMsg(null);
      await seatWaitlistEntry(resolvedPointCode, {
        entry_id: entry.id,
        table_id: table.id,
        start_time: startTime,
        duration_minutes: defaultDuration,
      });
      triggerHaptic('success');
      await refreshBookingsAndWaitlist();
    } catch (err: any) {
      triggerHaptic('error');
      setErrorMsg(err?.message || 'Не удалось посадить гостя из листа ожидания');
    }
  };

  const handleCancelWaitlist = async (entryId: string) => {
    if (!resolvedPointCode) return;
    try {
      setErrorMsg(null);
      await updateWaitlistStatus(resolvedPointCode, entryId, 'cancelled', null);
      const loadedWaitlist = await fetchBookingWaitlist(resolvedPointCode, selectedDate);
      setWaitlistForDate(loadedWaitlist);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Не удалось обновить лист ожидания');
    }
  };

  const handleMoveTable = async (tableId: string, posX: number, posY: number) => {
    if (!resolvedPointCode) return;
    // Optimistic update for responsive drag-and-drop
    setTables((prev) =>
      prev.map((t) => (t.id === tableId ? { ...t, pos_x: posX, pos_y: posY } : t))
    );
    try {
      setErrorMsg(null);
      const updated = await updateBookingTablePosition(resolvedPointCode, tableId, posX, posY);
      setTables((prev) => prev.map((t) => (t.id === tableId ? updated : t)));
    } catch (err: any) {
      setErrorMsg(err?.message || 'Не удалось сохранить координаты стола');
      const freshTables = await fetchBookingTables(resolvedPointCode);
      setTables(freshTables);
    }
  };

  const handleCreateTable = async (input: CreateBookingTableInput) => {
    if (!resolvedPointCode) return;
    try {
      setErrorMsg(null);
      await createBookingTable(resolvedPointCode, input);
      triggerHaptic('success');
      const freshTables = await fetchBookingTables(resolvedPointCode);
      setTables(freshTables);
    } catch (err: any) {
      triggerHaptic('error');
      setErrorMsg(err?.message || 'Не удалось создать стол');
      throw err;
    }
  };

  const handleUpdateTable = async (tableId: string, input: UpdateBookingTableInput) => {
    if (!resolvedPointCode) return;
    try {
      setErrorMsg(null);
      const updated = await updateBookingTable(resolvedPointCode, tableId, input);
      setTables((prev) => prev.map((t) => (t.id === tableId ? updated : t)));
    } catch (err: any) {
      setErrorMsg(err?.message || 'Не удалось обновить стол');
      throw err;
    }
  };

  const handleDeleteTable = async (tableId: string) => {
    if (!resolvedPointCode) return;
    try {
      setErrorMsg(null);
      await deleteBookingTable(resolvedPointCode, tableId);
      setTables((prev) => prev.filter((t) => t.id !== tableId));
      if (inspectedTable?.id === tableId) {
        setInspectedTable(null);
        setInspectedBooking(null);
      }
      triggerHaptic('success');
    } catch (err: any) {
      triggerHaptic('error');
      setErrorMsg(err?.message || 'Не удалось удалить стол');
    }
  };

  const handleSaveSettings = async (updates: SaveBookingSettingsInput) => {
    if (!resolvedPointCode) return;
    try {
      setErrorMsg(null);
      const saved = await saveBookingSettings(resolvedPointCode, updates);
      setSettings(saved);
      triggerHaptic('success');
    } catch (err: any) {
      triggerHaptic('error');
      setErrorMsg(err?.message || 'Не удалось сохранить настройки точки');
      throw err;
    }
  };

  const handleSeedDemo = async () => {
    if (!resolvedPointCode) return;
    setSeedingDemo(true);
    setErrorMsg(null);
    try {
      await seedBookingDemoData(resolvedPointCode, selectedDate);
      triggerHaptic('success');
      await loadAllBookingData(true);
    } catch (err: any) {
      triggerHaptic('error');
      setErrorMsg(err?.message || 'Не удалось заполнить демо-данными');
    } finally {
      setSeedingDemo(false);
    }
  };

  const updateSavedGuests = (nextProfiles: BookingGuestProfile[]) => {
    setSavedGuestProfiles(nextProfiles);
    if (resolvedPointCode) {
      saveBookingGuestsToStorage(resolvedPointCode, nextProfiles);
    }
  };

  const handleCreateGuestProfile = (input: {
    name: string;
    phone: string;
    vip: boolean;
    notes: string;
  }) => {
    if (!resolvedPointCode) return;
    const key = normalizeGuestPhoneKey(input.phone, input.name);
    const nextItem: BookingGuestProfile = {
      id: key,
      point_code: resolvedPointCode,
      name: input.name.trim(),
      phone: input.phone.trim(),
      vip: input.vip,
      visitsCount: 0,
      lastVisitDate: '',
      notes: input.notes.trim(),
      isManual: true,
    };
    const filtered = savedGuestProfiles.filter(
      (g) => normalizeGuestPhoneKey(g.phone, g.name) !== key && g.id !== key
    );
    updateSavedGuests([nextItem, ...filtered]);
    triggerHaptic('success');
  };

  const handleUpdateGuestProfile = (
    guestId: string,
    input: { name: string; phone: string; vip: boolean; notes: string }
  ) => {
    if (!resolvedPointCode) return;
    const existing = guests.find((g) => g.id === guestId);
    const key = normalizeGuestPhoneKey(input.phone, input.name);
    const updatedItem: BookingGuestProfile = {
      id: existing?.id || key,
      point_code: resolvedPointCode,
      name: input.name.trim(),
      phone: input.phone.trim(),
      vip: input.vip,
      visitsCount: existing?.visitsCount ?? 0,
      lastVisitDate: existing?.lastVisitDate ?? '',
      notes: input.notes.trim(),
      isManual: existing?.isManual,
    };
    const filtered = savedGuestProfiles.filter(
      (g) => g.id !== guestId && normalizeGuestPhoneKey(g.phone, g.name) !== key
    );
    updateSavedGuests([updatedItem, ...filtered]);
    triggerHaptic('success');
  };

  const handleDeleteGuestProfile = (guestId: string) => {
    const filtered = savedGuestProfiles.filter((g) => g.id !== guestId);
    updateSavedGuests(filtered);
  };

  if (!resolvedPointCode) {
    return (
      <div className="px-4 py-4 space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gray-100 dark:bg-neutral-800 text-xs font-bold text-gray-800 dark:text-neutral-200 hover:bg-gray-200 dark:hover:bg-neutral-700 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Назад в Premium
        </button>

        <div className="p-6 rounded-2xl bg-[#141518] border border-white/[0.08] text-center space-y-2 text-[#F4F4F6]">
          <AlertCircle className="w-7 h-7 text-amber-400 mx-auto" />
          <p className="text-sm font-bold">Не выбран код точки (point_code)</p>
          <p className="text-xs text-[#8E929B]">
            Для работы модуля бронирования выберите рабочую точку в профиле.
          </p>
        </div>
      </div>
    );
  }

  const navItems: Array<{
    id: BookingTab;
    label: string;
    icon: typeof LayoutGrid;
  }> = [
    { id: 'calendar', label: 'Календарь', icon: CalendarDays },
    { id: 'floor', label: 'Зал', icon: LayoutGrid },
    { id: 'timeline', label: 'Таймлайн', icon: CalendarClock },
    { id: 'guests', label: 'Гости', icon: Users },
    { id: 'settings', label: 'Точка', icon: Settings },
  ];

  return (
    <div className="min-h-full bg-[#0B0B0D] text-[#F4F4F6] flex flex-col">
      {/* Top Header with Back to Premium + Point Badge + + Бронь */}
      <header className="sticky top-0 z-30 bg-[#0B0B0D]/95 backdrop-blur-md border-b border-white/[0.08] px-3 py-2.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onBack();
            }}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#141518] border border-white/[0.1] hover:border-white/25 text-xs font-bold text-[#F4F4F6] transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#60A5FA]" />
            <span>Назад в Premium</span>
          </button>

          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => void loadAllBookingData(true)}
              disabled={refreshing}
              title="Обновить данные"
              className="w-8 h-8 rounded-xl bg-[#141518] border border-white/[0.08] text-[#8E929B] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#10B981]' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => openNewBookingModal(undefined, selectedTime)}
              className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#1E6BFF] hover:bg-[#3B82F6] text-xs font-bold text-white transition-colors shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Бронь</span>
            </button>
          </div>
        </div>

        {/* Point badge + Date switcher */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0D2821] border border-[#10B981]/35 text-[#34D399] text-[11px] font-semibold hover:bg-[#10B981]/20 transition-colors min-w-0 cursor-pointer"
          >
            <Store className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {settings?.venue_name || currentUser?.workplace_name || resolvedPointCode}
            </span>
          </button>

          <div className="flex items-center gap-0.5 bg-[#141518] border border-white/[0.08] rounded-xl p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setSelectedDate((d) => shiftDateStr(d, -1))}
              className="p-1 rounded-lg text-[#8E929B] hover:text-white"
              aria-label="Предыдущий день"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(getTodayDateStr())}
              className="px-2 py-0.5 text-[11px] font-semibold text-[#F4F4F6] hover:text-[#60A5FA] whitespace-nowrap"
            >
              {formatRussianDate(selectedDate)}
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate((d) => shiftDateStr(d, 1))}
              className="p-1 rounded-lg text-[#8E929B] hover:text-white"
              aria-label="Следующий день"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 5-Tab Bar inside module (keeps main ЧасПик bottom nav intact) */}
        <div className="grid grid-cols-5 gap-1 p-1 bg-[#141518] border border-white/[0.08] rounded-2xl">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setActiveTab(item.id);
                }}
                className={`min-h-[40px] px-1 py-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1E6BFF] text-white'
                    : 'text-[#8E929B] hover:text-[#F4F4F6]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 p-3.5 space-y-4 pb-6">
        {errorMsg && (
          <div className="p-3 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs text-[#FCA5A5] flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="p-0.5 text-[#FCA5A5] hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#1E6BFF]" />
            <p className="text-xs text-[#8E929B]">
              Загружаем бронирования точки {resolvedPointCode}...
            </p>
          </div>
        ) : (
          <>
            {/* Empty hall demo seed banner */}
            {tables.length === 0 && (
              <div className="p-3.5 rounded-2xl bg-[#141518] border border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#F4F4F6]">
                    Зал точки {resolvedPointCode} пуст
                  </p>
                  <p className="text-xs text-[#8E929B]">
                    Загрузите 12 демо-столов и тестовую бронь или создайте столы вручную.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSeedDemo()}
                  disabled={seedingDemo}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D2821] border border-[#10B981]/40 text-[#34D399] text-xs font-bold hover:bg-[#10B981]/20 disabled:opacity-60 cursor-pointer shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {seedingDemo ? 'Заполняем...' : 'Заполнить демо-данными'}
                </button>
              </div>
            )}

            {activeTab === 'calendar' && (
              <CalendarBookingsView
                tables={tables}
                monthBookings={monthBookings}
                bookingsForDate={bookingsForDate}
                waitlistForDate={waitlistForDate}
                selectedDate={selectedDate}
                selectedTime={selectedTime}
                openHour={openHour}
                closeHour={closeHour}
                unreadBookingIds={
                  new Set(
                    [...bookingsForDate, ...monthBookings]
                      .filter((b) => {
                        if (dismissedBookingIds.has(b.id)) return false;
                        if (isSameActorName(b.created_by, currentUser)) return false;
                        const ts = Date.parse(b.updated_at || b.created_at || '') || 0;
                        return ts > entrySeenMsRef.current;
                      })
                      .map((b) => b.id)
                  )
                }
                onSelectDate={setSelectedDate}
                onSelectBooking={(b) => {
                  setInspectedBooking(b);
                  setInspectedTable(tables.find((t) => t.id === b.table_id) || null);
                  setDismissedBookingIds((prev) => new Set([...prev, b.id]));
                  if (resolvedPointCode) markSectionSeen(resolvedPointCode, 'bookings');
                }}
                onStatusChange={handleStatusChange}
                onDeleteBooking={handleDeleteBooking}
                onAddWaitlist={handleAddWaitlist}
                onSeatWaitlist={handleSeatWaitlist}
                onCancelWaitlist={handleCancelWaitlist}
                onOpenNewBooking={(tId, tTime) => openNewBookingModal(tId, tTime)}
              />
            )}

            {activeTab === 'floor' && (
              <FloorPlanView
                tables={tables}
                bookingsForDate={bookingsForDate}
                openHour={openHour}
                closeHour={closeHour}
                selectedTime={selectedTime}
                onSelectTime={setSelectedTime}
                selectedTableId={syncedInspectedTable?.id || null}
                onSelectTable={(t) => {
                  setInspectedTable(t);
                  const live = computeTableLiveState(t.id, bookingsForDate, selectedTime, openHour);
                  setInspectedBooking(live.activeBooking || live.nextBooking || null);
                }}
                onMoveTable={handleMoveTable}
                onCreateTable={handleCreateTable}
                onDeleteTable={handleDeleteTable}
                onOpenNewBooking={(tId, tTime) => openNewBookingModal(tId, tTime)}
                onGoToSettings={() => setActiveTab('settings')}
                onSeedSampleData={handleSeedDemo}
              />
            )}

            {activeTab === 'timeline' && (
              <TimelineView
                tables={tables}
                bookingsForDate={bookingsForDate}
                openHour={openHour}
                closeHour={closeHour}
                onSelectBooking={(b) => {
                  setInspectedBooking(b);
                  setInspectedTable(tables.find((t) => t.id === b.table_id) || null);
                }}
                onCreateAtSlot={(tId, tTime) => openNewBookingModal(tId, tTime)}
              />
            )}

            {activeTab === 'guests' && (
              <GuestsView
                guests={guests}
                onCreateGuest={handleCreateGuestProfile}
                onUpdateGuest={handleUpdateGuestProfile}
                onDeleteGuest={handleDeleteGuestProfile}
                onBookForGuest={(g) => openNewBookingModal(undefined, selectedTime, g)}
              />
            )}

            {activeTab === 'settings' && settings && (
              <VenueSettingsView
                settings={settings}
                tables={tables}
                onSaveSettings={handleSaveSettings}
                onCreateTable={handleCreateTable}
                onUpdateTable={handleUpdateTable}
                onDeleteTable={handleDeleteTable}
                onSeedSampleData={handleSeedDemo}
              />
            )}
          </>
        )}
      </div>

      {/* Slide-Over Table/Booking Inspector */}
      <InspectorDrawer
        table={syncedInspectedTable}
        booking={syncedInspectedBooking}
        bookingsForDate={bookingsForDate}
        openHour={openHour}
        onClose={() => {
          setInspectedTable(null);
          setInspectedBooking(null);
        }}
        onSelectBooking={(b) => {
          setInspectedBooking(b);
          setInspectedTable(tables.find((t) => t.id === b.table_id) || null);
        }}
        onEditBooking={(b) => {
          setEditingBooking(b);
          setBookingModalOpen(true);
        }}
        onStatusChange={handleStatusChange}
        onDeleteBooking={handleDeleteBooking}
        onDeleteTable={handleDeleteTable}
        onNewBookingForTable={(tId) => openNewBookingModal(tId, selectedTime)}
      />

      {/* New / Edit Booking Modal */}
      {bookingModalOpen && (
        <BookingModal
          tables={tables}
          guests={guests}
          allBookings={Array.from(
            new Map(
              [...monthBookings, ...bookingsForDate].map((item) => [item.id, item])
            ).values()
          )}
          openHour={openHour}
          closeHour={closeHour}
          defaultDuration={defaultDuration}
          initialDate={selectedDate}
          initialTableId={modalPrefillTableId}
          initialTime={modalPrefillTime}
          initialGuest={modalPrefillGuest}
          editingBooking={editingBooking}
          onClose={() => {
            setBookingModalOpen(false);
            setEditingBooking(null);
            setModalPrefillGuest(null);
          }}
          onSave={handleSaveBooking}
        />
      )}
    </div>
  );
};
