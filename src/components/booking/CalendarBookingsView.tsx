import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ListChecks,
  Plus,
  Search,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  BOOKING_SOURCE_LABELS,
  BOOKING_STATUS_LABELS,
  BOOKING_ZONE_LABELS,
  type Booking,
  type BookingStatus,
  type BookingTable,
  type BookingWaitlistEntry,
  type CreateBookingWaitlistInput,
  type WaitlistZone,
} from '../../types/booking';
import {
  computeTableLiveState,
  formatBookingEndTime,
  getCurrentRoundedTime,
  getTodayDateStr,
  timeToServiceMinutes,
} from './bookingUtils';

interface CalendarBookingsViewProps {
  tables: BookingTable[];
  monthBookings: Booking[];
  bookingsForDate: Booking[];
  waitlistForDate: BookingWaitlistEntry[];
  selectedDate: string;
  selectedTime: string;
  openHour: number;
  closeHour: number;
  unreadBookingIds?: Set<string>;
  onSelectDate: (dateStr: string) => void;
  onSelectBooking: (booking: Booking) => void;
  onStatusChange: (bookingId: string, status: BookingStatus) => Promise<void>;
  onDeleteBooking: (bookingId: string) => Promise<void>;
  onAddWaitlist: (input: CreateBookingWaitlistInput) => Promise<void>;
  onSeatWaitlist: (
    entry: BookingWaitlistEntry,
    table: BookingTable,
    startTime: string
  ) => Promise<void>;
  onCancelWaitlist: (entryId: string) => Promise<void>;
  onOpenNewBooking: (tableId?: string, startTime?: string) => void;
}

const RU_MONTH_NAMES = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
];
const RU_WEEKDAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const RU_WEEKDAYS_FULL = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

export const CalendarBookingsView: React.FC<CalendarBookingsViewProps> = ({
  tables,
  monthBookings,
  bookingsForDate,
  waitlistForDate,
  selectedDate,
  selectedTime,
  openHour,
  closeHour,
  unreadBookingIds,
  onSelectDate,
  onSelectBooking,
  onStatusChange,
  onDeleteBooking,
  onAddWaitlist,
  onSeatWaitlist,
  onCancelWaitlist,
  onOpenNewBooking,
}) => {
  const [viewMode, setViewMode] = useState<'month' | 'day'>('month');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'seated' | 'history'>('all');
  const [showWaitlistForm, setShowWaitlistForm] = useState(false);
  const [wlName, setWlName] = useState('');
  const [wlPhone, setWlPhone] = useState('+7 ');
  const [wlParty, setWlParty] = useState(2);
  const [wlZone, setWlZone] = useState<WaitlistZone>('any');
  const [wlQuoted, setWlQuoted] = useState(20);
  const [wlNotes, setWlNotes] = useState('');
  const [submittingWl, setSubmittingWl] = useState(false);
  const [seatPickerId, setSeatPickerId] = useState<string | null>(null);

  const [selYear, selMonth] = selectedDate.split('-').map(Number);
  const todayStr = getTodayDateStr();

  const tableMap = useMemo(() => {
    const map = new Map<string, BookingTable>();
    for (const t of tables) map.set(t.id, t);
    return map;
  }, [tables]);

  const monthCells = useMemo(() => {
    const year = selYear || new Date().getFullYear();
    const monthIdx = (selMonth || new Date().getMonth() + 1) - 1;
    const firstDay = new Date(year, monthIdx, 1);
    const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
    const startOffset = (firstDay.getDay() + 6) % 7;
    const cells: Array<{ dateStr: string; dayNum: number; isCurrentMonth: boolean }> = [];

    const prevMonthDays = new Date(year, monthIdx, 0).getDate();
    for (let i = startOffset - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const dt = new Date(year, monthIdx - 1, d);
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, '0');
      const day = String(dt.getDate()).padStart(2, '0');
      cells.push({ dateStr: `${y}-${m}-${day}`, dayNum: d, isCurrentMonth: false });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const m = String(monthIdx + 1).padStart(2, '0');
      const day = String(d).padStart(2, '0');
      cells.push({ dateStr: `${year}-${m}-${day}`, dayNum: d, isCurrentMonth: true });
    }

    while (cells.length % 7 !== 0) {
      const nextDay = cells.length - (startOffset + daysInMonth) + 1;
      const dt = new Date(year, monthIdx + 1, nextDay);
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, '0');
      const day = String(dt.getDate()).padStart(2, '0');
      cells.push({ dateStr: `${y}-${m}-${day}`, dayNum: nextDay, isCurrentMonth: false });
    }
    return cells;
  }, [selYear, selMonth]);

  const bookingsByDate = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of monthBookings) {
      if (b.status === 'cancelled' || b.status === 'no_show') continue;
      const arr = map.get(b.date) || [];
      arr.push(b);
      map.set(b.date, arr);
    }
    return map;
  }, [monthBookings]);

  const dayStats = useMemo(() => {
    const active = bookingsForDate.filter(
      (b) => b.status !== 'cancelled' && b.status !== 'no_show'
    );
    const totalGuests = active.reduce((acc, b) => acc + b.party_size, 0);
    const seatedCount = active.filter((b) => b.status === 'seated').length;
    const totalDeposit = active.reduce((acc, b) => acc + (b.deposit || 0), 0);
    const activeTablesCount = tables.filter((t) => t.is_active).length;

    let busyNow = 0;
    for (const t of tables) {
      if (!t.is_active) continue;
      const st = computeTableLiveState(t.id, bookingsForDate, selectedTime, openHour);
      if (st.kind !== 'free') busyNow += 1;
    }

    const occupancy = activeTablesCount > 0 ? Math.round((busyNow / activeTablesCount) * 100) : 0;

    return {
      totalBookings: active.length,
      totalGuests,
      seatedCount,
      totalDeposit,
      occupancy,
    };
  }, [bookingsForDate, tables, selectedTime, openHour]);

  const filteredDayBookings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookingsForDate
      .filter((b) => {
        if (statusFilter === 'active') return b.status === 'pending' || b.status === 'confirmed';
        if (statusFilter === 'seated') return b.status === 'seated';
        if (statusFilter === 'history') {
          return b.status === 'completed' || b.status === 'cancelled' || b.status === 'no_show';
        }
        return true;
      })
      .filter((b) => {
        if (!q) return true;
        return (
          b.guest_name.toLowerCase().includes(q) ||
          b.guest_phone.toLowerCase().includes(q) ||
          (tableMap.get(b.table_id)?.label.toLowerCase().includes(q) ?? false)
        );
      })
      .sort(
        (a, b) =>
          timeToServiceMinutes(a.start_time, openHour) -
          timeToServiceMinutes(b.start_time, openHour)
      );
  }, [bookingsForDate, statusFilter, search, tableMap, openHour]);

  const waitingEntries = useMemo(
    () => waitlistForDate.filter((w) => w.status === 'waiting'),
    [waitlistForDate]
  );

  const currentRoundTime = useMemo(
    () => getCurrentRoundedTime(openHour, closeHour),
    [openHour, closeHour]
  );

  const shiftMonth = (delta: number) => {
    const dt = new Date(selYear, selMonth - 1 + delta, 1);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    onSelectDate(`${y}-${m}-01`);
  };

  const selectedDayTitle = useMemo(() => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return `${RU_WEEKDAYS_FULL[dt.getDay()]}, ${d} ${RU_MONTH_NAMES[m - 1].toLowerCase()}`;
  }, [selectedDate]);

  const handleCreateWaitlist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wlName.trim() || wlPhone.trim().length < 3) return;
    setSubmittingWl(true);
    try {
      await onAddWaitlist({
        guest_name: wlName,
        guest_phone: wlPhone,
        party_size: wlParty,
        preferred_zone: wlZone,
        quoted_minutes: wlQuoted,
        date: selectedDate,
        notes: wlNotes,
      });
      setWlName('');
      setWlPhone('+7 ');
      setWlParty(2);
      setWlNotes('');
      setShowWaitlistForm(false);
    } finally {
      setSubmittingWl(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Royal Blue Shift Summary Card */}
      <div className="rounded-2xl bg-gradient-to-br from-[#1E6BFF] to-[#1554D1] p-4 text-white space-y-3 shadow-lg shadow-blue-950/30">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/75">
              Сводка смены
            </p>
            <div className="flex items-baseline gap-2 mt-0.5 flex-wrap">
              <span className="text-2xl font-extrabold font-mono">{dayStats.totalGuests} г.</span>
              <span className="px-2 py-0.5 rounded-md bg-white/15 text-[11px] font-mono font-semibold">
                {dayStats.totalBookings} броней
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenNewBooking(undefined, selectedTime)}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-semibold text-white inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Бронь
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl bg-white/10 border border-white/15 px-3 py-2.5 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <UserCheck className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="text-[11px] text-white/75">За столом</div>
              <div className="text-sm font-bold font-mono">{dayStats.seatedCount}</div>
            </div>
          </div>

          <div className="rounded-xl bg-white/10 border border-white/15 px-3 py-2.5 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="text-[11px] text-white/75">Загрузка на {selectedTime}</div>
              <div className="text-sm font-bold font-mono">{dayStats.occupancy}%</div>
            </div>
          </div>
        </div>

        <div className="rounded-xl bg-white/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
          <span>
            Депозиты:{' '}
            <strong className="font-mono">{dayStats.totalDeposit.toLocaleString('ru-RU')} ₽</strong>
          </span>
          <span className="font-mono text-white/90">Очередь: {waitingEntries.length}</span>
        </div>
      </div>

      {/* Waitlist Panel */}
      <section className="bg-[#141518] border border-white/[0.08] rounded-2xl overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#FF6B1A]/15 border border-[#FF6B1A]/35 text-[#FF6B1A] flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[#F4F4F6]">Лист ожидания</h2>
              <p className="text-[11px] text-[#8E929B]">
                Живая очередь: <span className="font-mono text-[#F4F4F6]">{waitingEntries.length}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowWaitlistForm((v) => !v)}
            className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#1E6BFF] text-white text-xs font-semibold hover:bg-[#3B82F6] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            В очередь
          </button>
        </div>

        {showWaitlistForm && (
          <form
            onSubmit={handleCreateWaitlist}
            className="p-3.5 border-b border-white/[0.08] bg-[#181A1F] space-y-2.5"
          >
            <input
              type="text"
              required
              maxLength={100}
              value={wlName}
              onChange={(e) => setWlName(e.target.value)}
              placeholder="Имя гостя"
              className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                minLength={3}
                maxLength={32}
                value={wlPhone}
                onChange={(e) => setWlPhone(e.target.value)}
                className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
              />
              <input
                type="number"
                min={1}
                max={20}
                value={wlParty}
                onChange={(e) => setWlParty(Number(e.target.value))}
                className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={wlZone}
                onChange={(e) => setWlZone(e.target.value as WaitlistZone)}
                className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-2.5 py-2 text-xs text-[#F4F4F6]"
              >
                <option value="any">Любая зона</option>
                <option value="main">Основной зал</option>
                <option value="bar">Барная стойка</option>
                <option value="vip">VIP-лаунж</option>
                <option value="terrace">Терраса</option>
              </select>
              <select
                value={wlQuoted}
                onChange={(e) => setWlQuoted(Number(e.target.value))}
                className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-2.5 py-2 text-xs font-mono text-[#F4F4F6]"
              >
                <option value={15}>~15 мин</option>
                <option value={20}>~20 мин</option>
                <option value={30}>~30 мин</option>
                <option value={45}>~45 мин</option>
              </select>
            </div>
            <input
              type="text"
              maxLength={300}
              value={wlNotes}
              onChange={(e) => setWlNotes(e.target.value)}
              placeholder="Заметка (опционально)"
              className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowWaitlistForm(false)}
                className="px-3 py-1.5 text-xs text-[#8E929B] hover:text-white"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={submittingWl}
                className="px-4 py-1.5 rounded-xl bg-[#10B981] text-[#051811] text-xs font-bold hover:bg-[#34D399]"
              >
                {submittingWl ? 'Добавляем...' : 'Добавить'}
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-white/[0.06] max-h-[240px] overflow-y-auto">
          {waitingEntries.length === 0 ? (
            <div className="p-4 text-center text-xs text-[#8E929B]">
              Сейчас у входа нет ожидающих гостей.
            </div>
          ) : (
            waitingEntries.map((entry) => {
              const suitableFreeTables = tables.filter((t) => {
                if (!t.is_active || t.seats < entry.party_size) return false;
                if (entry.preferred_zone !== 'any' && t.zone !== entry.preferred_zone) return false;
                const state = computeTableLiveState(
                  t.id,
                  bookingsForDate,
                  currentRoundTime,
                  openHour
                );
                return state.kind === 'free';
              });

              return (
                <div key={entry.id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#F4F4F6] truncate">
                        {entry.guest_name}
                      </div>
                      <div className="text-xs text-[#8E929B] font-mono">
                        {entry.party_size} г. ·{' '}
                        {entry.preferred_zone === 'any'
                          ? 'Любая зона'
                          : BOOKING_ZONE_LABELS[entry.preferred_zone]}{' '}
                        · {entry.guest_phone}
                      </div>
                    </div>
                    <span className="text-xs font-mono font-semibold text-[#FF6B1A] shrink-0">
                      ~{entry.quoted_minutes} м
                    </span>
                  </div>

                  {seatPickerId === entry.id ? (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex flex-wrap gap-1.5">
                        {suitableFreeTables.length === 0 ? (
                          <span className="text-xs text-[#F59E0B]">
                            Подходящих свободных столов сейчас нет.
                          </span>
                        ) : (
                          suitableFreeTables.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={async () => {
                                await onSeatWaitlist(entry, t, currentRoundTime);
                                setSeatPickerId(null);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#10B981] text-[#051811] text-xs font-mono font-bold hover:bg-[#34D399]"
                            >
                              {t.label} ({t.seats} м.)
                            </button>
                          ))
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setSeatPickerId(null)}
                        className="text-[11px] text-[#8E929B] hover:text-white"
                      >
                        Скрыть
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => setSeatPickerId(entry.id)}
                        className="px-3 py-1.5 rounded-lg bg-[#10B981] text-[#051811] text-xs font-bold hover:bg-[#34D399]"
                      >
                        Посадить за стол
                      </button>
                      <button
                        type="button"
                        onClick={() => void onCancelWaitlist(entry.id)}
                        className="text-xs text-[#8E929B] hover:text-[#F87171]"
                      >
                        Убрать
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Switcher: Сетка месяца / Список смены */}
      <div className="grid grid-cols-2 gap-1 p-1 bg-[#141518] border border-white/[0.08] rounded-2xl">
        <button
          type="button"
          onClick={() => setViewMode('month')}
          className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            viewMode === 'month' ? 'bg-[#1E6BFF] text-white' : 'text-[#8E929B] hover:text-white'
          }`}
        >
          <CalendarDays className="w-3.5 h-3.5" />
          Сетка месяца
        </button>
        <button
          type="button"
          onClick={() => setViewMode('day')}
          className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
            viewMode === 'day' ? 'bg-[#1E6BFF] text-white' : 'text-[#8E929B] hover:text-white'
          }`}
        >
          <ListChecks className="w-3.5 h-3.5" />
          Список смены
        </button>
      </div>

      {/* Month Calendar Grid */}
      {viewMode === 'month' && (
        <section className="bg-[#141518] border border-white/[0.08] rounded-2xl p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#F4F4F6] flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4 text-[#1E6BFF]" />
              {RU_MONTH_NAMES[(selMonth || 1) - 1]} {selYear}
            </h3>
            <div className="flex items-center gap-1 bg-[#0B0B0D] border border-white/[0.08] rounded-xl p-0.5">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="p-1.5 rounded-lg text-[#8E929B] hover:text-white"
                aria-label="Предыдущий месяц"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 text-xs font-semibold text-[#F4F4F6]">
                {RU_MONTH_NAMES[(selMonth || 1) - 1]}
              </span>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="p-1.5 rounded-lg text-[#8E929B] hover:text-white"
                aria-label="Следующий месяц"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[#737780]">
            {RU_WEEKDAYS_SHORT.map((wd, i) => (
              <div key={wd} className={i >= 5 ? 'text-[#F87171]' : ''}>
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {monthCells.map((cell) => {
              const dayBookings = bookingsByDate.get(cell.dateStr) || [];
              const guestsSum = dayBookings.reduce((acc, b) => acc + b.party_size, 0);
              const isSelected = cell.dateStr === selectedDate;
              const isToday = cell.dateStr === todayStr;

              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  onClick={() => onSelectDate(cell.dateStr)}
                  className={`min-h-[54px] p-1 rounded-xl border text-left transition-all flex flex-col justify-between cursor-pointer ${
                    isSelected
                      ? 'bg-[#1E6BFF] border-[#60A5FA] text-white'
                      : isToday
                        ? 'bg-[#181B22] border-[#1E6BFF]/50 text-[#F4F4F6]'
                        : cell.isCurrentMonth
                          ? 'bg-[#0B0B0D]/70 border-white/[0.06] text-[#F4F4F6] hover:border-white/20'
                          : 'bg-transparent border-transparent text-[#4B4F58]'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-[11px] font-mono font-bold">{cell.dayNum}</span>
                    {dayBookings.length > 0 && (
                      <span
                        className={`text-[9px] font-mono px-1 rounded ${
                          isSelected
                            ? 'bg-white/25 text-white'
                            : 'bg-[#1E6BFF]/25 text-[#93C5FD]'
                        }`}
                      >
                        {dayBookings.length}
                      </span>
                    )}
                  </div>
                  {dayBookings.length > 0 ? (
                    <div
                      className={`text-[9px] font-mono truncate rounded px-1 py-0.5 ${
                        isSelected ? 'bg-white/20 text-white' : 'bg-[#0F1B36] text-[#93C5FD]'
                      }`}
                    >
                      {guestsSum} г.
                    </div>
                  ) : (
                    <span className="text-[9px] opacity-0">0</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Selected Day Bookings Ledger */}
      <section className="rounded-2xl bg-[#0B1C16] border border-[#10B981]/30 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#F4F4F6]">{selectedDayTitle}</h3>
            <p className="text-xs text-[#8BBAA8] font-mono">
              Броней: {filteredDayBookings.length} · Гостей: {dayStats.totalGuests}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenNewBooking(undefined, selectedTime)}
            className="min-h-[34px] px-3 py-1.5 rounded-xl bg-[#1E6BFF] text-white text-xs font-bold inline-flex items-center gap-1 hover:bg-[#3B82F6] whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Добавить
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-1 p-1 bg-[#0B0B0D]/70 border border-white/[0.08] rounded-xl overflow-x-auto">
            {(
              [
                ['all', 'Все'],
                ['active', 'Ожидаются'],
                ['seated', 'За столом'],
                ['history', 'Архив'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusFilter(k)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === k ? 'bg-[#1E6BFF] text-white' : 'text-[#8E929B] hover:text-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#7D818B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Имя, телефон, стол..."
              className="w-full bg-[#0B0B0D]/80 border border-white/[0.1] rounded-xl pl-8 pr-3 py-2 text-xs text-[#F4F4F6] placeholder:text-[#686C75] focus:outline-none focus:border-[#1E6BFF]"
            />
          </div>
        </div>

        {filteredDayBookings.length === 0 ? (
          <div className="p-6 rounded-xl bg-[#0B0B0D]/50 border border-white/[0.06] text-center space-y-1.5">
            <p className="text-sm font-semibold text-[#F4F4F6]">На этот день броней нет</p>
            <p className="text-xs text-[#8E929B]">
              Нажмите «Добавить», чтобы записать гостей на стол.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredDayBookings.map((b) => {
              const table = tableMap.get(b.table_id);
              const cardTone =
                b.status === 'seated'
                  ? 'bg-[#24150B]/90 border-[#FF6B1A]/40'
                  : b.status === 'completed'
                    ? 'bg-[#141518]/80 border-white/[0.08]'
                    : 'bg-[#0F1B36]/90 border-[#1E6BFF]/35';
              const statusTextColor =
                b.status === 'seated'
                  ? 'text-[#FF8A47]'
                  : b.status === 'confirmed'
                    ? 'text-[#60A5FA]'
                    : b.status === 'pending'
                      ? 'text-[#FBBF24]'
                      : b.status === 'completed'
                        ? 'text-[#34D399]'
                        : 'text-[#F87171]';

              return (
                <div
                  key={b.id}
                  onClick={() => onSelectBooking(b)}
                  className={`p-3 rounded-xl border ${cardTone} cursor-pointer hover:brightness-110 transition-all space-y-2`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-white/10 flex flex-col items-center justify-center shrink-0 font-mono">
                      <span className="text-xs font-bold text-white leading-none">
                        {table?.label || '—'}
                      </span>
                      <span className="text-[10px] text-white/70 mt-0.5">{b.party_size} г.</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {unreadBookingIds?.has(b.id) && (
                          <span
                            aria-label="Новая или обновлённая бронь"
                            className="w-2 h-2 rounded-full bg-rose-500 shrink-0"
                          />
                        )}
                        <span className="text-sm font-bold text-[#F4F4F6] truncate">
                          {b.guest_name}
                        </span>
                        {unreadBookingIds?.has(b.id) && (
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-400 shrink-0">
                            Новое
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#989CA6] font-mono truncate">
                        {b.start_time}–
                        {formatBookingEndTime(b.start_time, b.duration_minutes, openHour)} ·{' '}
                        {b.guest_phone} · {BOOKING_SOURCE_LABELS[b.source]}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className={`text-xs font-semibold ${statusTextColor}`}>
                      {BOOKING_STATUS_LABELS[b.status]}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(b.status === 'pending' || b.status === 'confirmed') && (
                        <button
                          type="button"
                          onClick={() => void onStatusChange(b.id, 'seated')}
                          className="px-2.5 py-1 rounded-lg bg-[#10B981] text-[#051811] text-xs font-bold hover:bg-[#34D399]"
                        >
                          Посадить
                        </button>
                      )}
                      {b.status === 'seated' && (
                        <button
                          type="button"
                          onClick={() => void onStatusChange(b.id, 'completed')}
                          className="px-2.5 py-1 rounded-lg bg-white/15 text-white text-xs font-semibold hover:bg-white/25 inline-flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Закрыть
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void onDeleteBooking(b.id)}
                        className="p-1.5 rounded-lg text-[#8E929B] hover:text-[#F87171]"
                        title="Удалить бронь"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
