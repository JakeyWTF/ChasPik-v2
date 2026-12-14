import {
  ArrowLeftRight,
  BookOpen,
  CalendarCheck2,
  Check,
  ClipboardCheck,
  Loader2,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { formatHandoverDateRu } from '../../data/handoverDefaults';
import { formatDateRu, getTodayIsoDate } from '../../data/revisionDefaults';
import { triggerHaptic } from '../../lib/telegram';
import { createBooking, fetchBookingsByPoint, fetchBookingTables } from '../../services/bookingService';
import { handoverRepository } from '../../services/handoverService';
import { revisionRepository } from '../../services/revisionService';
import { loadPointTtkQuickList } from '../../services/teamChatService';
import type { TtkCardItem } from '../../types';
import { BOOKING_ZONE_LABELS, type Booking, type BookingTable } from '../../types/booking';
import type { ShiftHandoverBundle } from '../../types/handover';
import type { RevisionBundle } from '../../types/inventory';
import type {
  BookingAttachmentData,
  HandoverAttachmentData,
  RevisionAttachmentData,
  TeamChatAttachmentData,
  TeamChatAttachmentType,
  TtkAttachmentData,
} from '../../types/teamChat';

interface TeamChatAttachmentPickerModalProps {
  isOpen: boolean;
  pointCode: string;
  activePointId?: string;
  venueName?: string;
  actorName: string;
  onClose: () => void;
  onSelectAttachment: (type: TeamChatAttachmentType, data: TeamChatAttachmentData) => void;
}

const TAB_ITEMS: Array<{
  id: TeamChatAttachmentType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'ttk', label: 'ТТК', icon: BookOpen },
  { id: 'revision', label: 'Ревизия', icon: ClipboardCheck },
  { id: 'handover', label: 'Смена', icon: ArrowLeftRight },
  { id: 'booking', label: 'Бронь', icon: CalendarCheck2 },
];

export const TeamChatAttachmentPickerModal: React.FC<TeamChatAttachmentPickerModalProps> = ({
  isOpen,
  pointCode,
  activePointId,
  venueName,
  actorName,
  onClose,
  onSelectAttachment,
}) => {
  const [activeTab, setActiveTab] = useState<TeamChatAttachmentType>('ttk');
  const [searchQuery, setSearchQuery] = useState('');

  const [ttkList, setTtkList] = useState<TtkCardItem[]>([]);
  const [revisions, setRevisions] = useState<RevisionBundle[]>([]);
  const [handovers, setHandovers] = useState<ShiftHandoverBundle[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [bookingTables, setBookingTables] = useState<BookingTable[]>([]);

  const [loadingTab, setLoadingTab] = useState<Record<TeamChatAttachmentType, boolean>>({
    ttk: false,
    revision: false,
    handover: false,
    booking: false,
  });

  // Booking tab sub-mode: pick existing or quick fill
  const [bookingMode, setBookingMode] = useState<'list' | 'quick'>('list');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [bookingDate, setBookingDate] = useState(getTodayIsoDate);
  const [startTime, setStartTime] = useState('19:30');
  const [guestsCount, setGuestsCount] = useState('2');
  const [selectedTableId, setSelectedTableId] = useState('');
  const [customTableLabel, setCustomTableLabel] = useState('');
  const [bookingNotes, setBookingNotes] = useState('');
  const [alsoSaveToBookings, setAlsoSaveToBookings] = useState(false);
  const [isCreatingBooking, setIsCreatingBooking] = useState(false);
  const [quickBookingError, setQuickBookingError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !pointCode) return;
    let cancelled = false;

    const loadTab = async () => {
      setLoadingTab((prev) => ({ ...prev, [activeTab]: true }));
      try {
        if (activeTab === 'ttk') {
          const cards = await loadPointTtkQuickList(pointCode, activePointId);
          if (!cancelled) setTtkList(cards);
        } else if (activeTab === 'revision') {
          const loaded = await revisionRepository.listBundles(pointCode, {
            defaultVenueName: venueName || pointCode,
            createdBy: actorName,
          });
          if (!cancelled) setRevisions(loaded);
        } else if (activeTab === 'handover') {
          const { bundles } = await handoverRepository.loadHandovers(pointCode, {
            defaultFromEmployee: actorName,
          });
          if (!cancelled) setHandovers(bundles);
        } else if (activeTab === 'booking') {
          const [loadedBookings, loadedTables] = await Promise.all([
            fetchBookingsByPoint(pointCode, 60).catch(() => [] as Booking[]),
            fetchBookingTables(pointCode).catch(() => [] as BookingTable[]),
          ]);
          if (!cancelled) {
            setBookings(loadedBookings);
            setBookingTables(loadedTables);
            if (loadedBookings.length === 0) {
              setBookingMode('quick');
            }
          }
        }
      } catch (err) {
        console.warn('Error loading chat picker entities:', err);
      } finally {
        if (!cancelled) {
          setLoadingTab((prev) => ({ ...prev, [activeTab]: false }));
        }
      }
    };

    void loadTab();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, pointCode, activePointId, venueName, actorName]);

  const query = searchQuery.trim().toLowerCase();

  const filteredTtk = useMemo(() => {
    if (!query) return ttkList;
    return ttkList.filter((card) => card.title.toLowerCase().includes(query));
  }, [ttkList, query]);

  const filteredRevisions = useMemo(() => {
    if (!query) return revisions;
    return revisions.filter(
      (b) =>
        b.revision.title.toLowerCase().includes(query) ||
        b.revision.revision_date.includes(query)
    );
  }, [revisions, query]);

  const filteredHandovers = useMemo(() => {
    if (!query) return handovers;
    return handovers.filter(
      (b) =>
        b.handover.shift_date.includes(query) ||
        b.handover.from_employee.toLowerCase().includes(query) ||
        b.handover.to_employee.toLowerCase().includes(query)
    );
  }, [handovers, query]);

  const tableLabelMap = useMemo(() => {
    const map = new Map<string, BookingTable>();
    for (const table of bookingTables) {
      map.set(table.id, table);
    }
    return map;
  }, [bookingTables]);

  const filteredBookings = useMemo(() => {
    const sorted = [...bookings].sort((a, b) =>
      `${b.date} ${b.start_time}`.localeCompare(`${a.date} ${a.start_time}`)
    );
    if (!query) return sorted;
    return sorted.filter(
      (b) =>
        b.guest_name.toLowerCase().includes(query) ||
        (b.guest_phone || '').toLowerCase().includes(query) ||
        b.date.includes(query)
    );
  }, [bookings, query]);

  if (!isOpen) return null;

  const getTtkCategoryLabel = (cat: string) => {
    if (cat === 'prep') return 'Заготовка';
    if (cat === 'drinks') return 'Напиток';
    return 'Блюдо';
  };

  const handleSelectTtk = (card: TtkCardItem) => {
    triggerHaptic('light');
    const payload: TtkAttachmentData = {
      kind: 'ttk',
      ttkId: card.id,
      title: card.title,
      category: getTtkCategoryLabel(card.category),
      yieldLabel: card.yieldLabel,
      ingredientsCount: card.ingredients?.length || 0,
    };
    onSelectAttachment('ttk', payload);
    onClose();
  };

  const handleSelectRevision = (bundle: RevisionBundle) => {
    triggerHaptic('light');
    const enteredCount = bundle.items.filter((i) => (i.actual_qty ?? 0) > 0).length;
    const totalCount = bundle.items.length;
    const payload: RevisionAttachmentData = {
      kind: 'revision',
      revisionId: bundle.revision.id,
      title: bundle.revision.title,
      revisionDate: bundle.revision.revision_date,
      venueName: bundle.revision.venue_name,
      enteredCount,
      totalCount,
      status: bundle.revision.saved_at ? 'saved' : 'draft',
    };
    onSelectAttachment('revision', payload);
    onClose();
  };

  const handleSelectHandover = (bundle: ShiftHandoverBundle) => {
    triggerHaptic('light');
    const openTasksCount = bundle.tasks.filter((t) => !t.is_completed).length;
    const checklistDoneCount = bundle.checklist.filter((c) => c.is_done).length;
    const payload: HandoverAttachmentData = {
      kind: 'handover',
      handoverId: bundle.handover.id,
      shiftDate: bundle.handover.shift_date,
      fromEmployee: bundle.handover.from_employee || undefined,
      toEmployee: bundle.handover.to_employee || undefined,
      cashStatus: bundle.handover.cash_register_status || undefined,
      keysStatus: bundle.handover.keys_status || undefined,
      openTasksCount,
      totalTasksCount: bundle.tasks.length,
      checklistDoneCount,
      checklistTotalCount: bundle.checklist.length,
      isAcknowledged: bundle.handover.is_acknowledged,
    };
    onSelectAttachment('handover', payload);
    onClose();
  };

  const handleSelectExistingBooking = (b: Booking) => {
    triggerHaptic('light');
    const table = b.table_id ? tableLabelMap.get(b.table_id) : undefined;
    const payload: BookingAttachmentData = {
      kind: 'booking',
      bookingId: b.id,
      guestName: b.guest_name,
      guestPhone: b.guest_phone || undefined,
      bookingDate: b.date,
      startTime: b.start_time.slice(0, 5),
      guestsCount: b.party_size,
      tableLabel: table?.label || undefined,
      zoneLabel: table ? BOOKING_ZONE_LABELS[table.zone] : undefined,
      notes: b.notes || undefined,
      status: b.status,
    };
    onSelectAttachment('booking', payload);
    onClose();
  };

  const handleAttachQuickBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanGuest = guestName.trim();
    if (!cleanGuest) {
      setQuickBookingError('Укажите имя гостя');
      triggerHaptic('error');
      return;
    }

    const parsedGuests = Math.max(1, Number(guestsCount) || 2);
    const chosenTableId =
      selectedTableId || (alsoSaveToBookings && bookingTables[0] ? bookingTables[0].id : '');
    const chosenTable = chosenTableId ? tableLabelMap.get(chosenTableId) : undefined;
    const resolvedTableLabel = chosenTable?.label || customTableLabel.trim() || undefined;
    const resolvedZoneLabel = chosenTable ? BOOKING_ZONE_LABELS[chosenTable.zone] : undefined;

    setQuickBookingError(null);
    let createdBookingId: string | undefined;

    if (alsoSaveToBookings && pointCode) {
      if (!chosenTableId) {
        setQuickBookingError('Для записи в журнал броней сначала добавьте стол в «Бронировании»');
        triggerHaptic('error');
        return;
      }
      setIsCreatingBooking(true);
      try {
        const created = await createBooking(pointCode, {
          table_id: chosenTableId,
          guest_name: cleanGuest,
          guest_phone: guestPhone.trim() || '---',
          party_size: parsedGuests,
          date: bookingDate || getTodayIsoDate(),
          start_time: startTime || '19:30',
          duration_minutes: 120,
          status: 'confirmed',
          notes: bookingNotes.trim() || '',
          created_by: actorName,
        });
        createdBookingId = created.id;
      } catch (err) {
        setQuickBookingError(
          err instanceof Error
            ? `Не удалось сохранить в журнал броней: ${err.message}`
            : 'Не удалось сохранить в журнал броней'
        );
        setIsCreatingBooking(false);
        return;
      } finally {
        setIsCreatingBooking(false);
      }
    }

    triggerHaptic('success');
    const payload: BookingAttachmentData = {
      kind: 'booking',
      bookingId: createdBookingId,
      guestName: cleanGuest,
      guestPhone: guestPhone.trim() || undefined,
      bookingDate: bookingDate || getTodayIsoDate(),
      startTime: startTime || '19:30',
      guestsCount: parsedGuests,
      tableLabel: resolvedTableLabel,
      zoneLabel: resolvedZoneLabel,
      notes: bookingNotes.trim() || undefined,
      status: 'confirmed',
    };
    onSelectAttachment('booking', payload);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Прикрепить карточку точки"
    >
      <div
        className="w-full max-w-md max-h-[86vh] bg-white dark:bg-[#161B22] border-t sm:border border-gray-200 dark:border-[#30363D] rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center flex-shrink-0">
          <div className="w-10 h-1 rounded-full bg-gray-300 dark:bg-neutral-700" />
        </div>

        {/* Header */}
        <div className="px-4 pt-2 pb-3 border-b border-gray-100 dark:border-[#30363D] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-gray-900 dark:text-[#F0F6FC] truncate">
              Прикрепить карточку
            </h3>
            <p className="text-[11px] text-gray-500 dark:text-[#8B949E]">
              Точка {pointCode} · быстрый переход из чата
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl bg-gray-100 dark:bg-[#0D1117] hover:bg-gray-200 dark:hover:bg-neutral-800 text-gray-500 dark:text-[#8B949E] flex items-center justify-center transition cursor-pointer flex-shrink-0"
            aria-label="Закрыть"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 4 Tabs */}
        <div className="px-4 pt-3 pb-2 grid grid-cols-4 gap-1.5 flex-shrink-0">
          {TAB_ITEMS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setActiveTab(tab.id);
                  setSearchQuery('');
                }}
                className={`min-h-[42px] px-2 py-2 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                  active
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                    : 'bg-gray-50 dark:bg-[#0D1117] border-gray-200 dark:border-[#30363D] text-gray-600 dark:text-[#8B949E] hover:text-gray-900 dark:hover:text-[#F0F6FC]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[11px] leading-none">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Search bar (hidden in quick booking form) */}
        {!(activeTab === 'booking' && bookingMode === 'quick') && (
          <div className="px-4 pb-2 flex-shrink-0">
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 dark:text-[#8B949E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  activeTab === 'ttk'
                    ? 'Поиск по названию ТТК...'
                    : activeTab === 'revision'
                      ? 'Поиск по названию или дате...'
                      : activeTab === 'handover'
                        ? 'Поиск по дате или сотруднику...'
                        : 'Поиск по имени гостя или телефону...'
                }
                className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs font-medium text-gray-900 dark:text-[#F0F6FC] placeholder:text-gray-400 dark:placeholder:text-[#8B949E] focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        )}

        {/* Booking sub-toggle */}
        {activeTab === 'booking' && (
          <div className="px-4 pb-2 grid grid-cols-2 gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={() => setBookingMode('list')}
              className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                bookingMode === 'list'
                  ? 'bg-blue-500/15 border-blue-500/50 text-blue-700 dark:text-blue-300'
                  : 'bg-gray-50 dark:bg-[#0D1117] border-gray-200 dark:border-[#30363D] text-gray-600 dark:text-[#8B949E]'
              }`}
            >
              Из броней ({bookings.length})
            </button>
            <button
              type="button"
              onClick={() => setBookingMode('quick')}
              className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                bookingMode === 'quick'
                  ? 'bg-blue-500/15 border-blue-500/50 text-blue-700 dark:text-blue-300'
                  : 'bg-gray-50 dark:bg-[#0D1117] border-gray-200 dark:border-[#30363D] text-gray-600 dark:text-[#8B949E]'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Быстрая карточка</span>
            </button>
          </div>
        )}

        {/* Content body */}
        <div className="px-4 pb-5 pt-1 overflow-y-auto flex-1 space-y-2">
          {loadingTab[activeTab] ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-gray-500 dark:text-[#8B949E]">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
              <span className="text-xs font-medium">Загрузка данных точки...</span>
            </div>
          ) : activeTab === 'ttk' ? (
            filteredTtk.length === 0 ? (
              <div className="py-8 text-center text-xs text-gray-500 dark:text-[#8B949E]">
                ТТК не найдены
              </div>
            ) : (
              filteredTtk.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => handleSelectTtk(card)}
                  className="w-full text-left p-3 rounded-2xl bg-gray-50 dark:bg-[#0D1117] hover:bg-indigo-50/70 dark:hover:bg-indigo-950/30 border border-gray-200 dark:border-[#30363D] hover:border-indigo-400/60 transition cursor-pointer space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-extrabold text-gray-900 dark:text-[#F0F6FC] truncate">
                      {card.title}
                    </span>
                    <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-300 flex-shrink-0">
                      Выбрать
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-[#8B949E]">
                    {getTtkCategoryLabel(card.category)}
                    {card.yieldLabel ? ` · Выход: ${card.yieldLabel}` : ''}
                    {card.ingredients?.length ? ` · ${card.ingredients.length} ингр.` : ''}
                  </p>
                </button>
              ))
            )
          ) : activeTab === 'revision' ? (
            filteredRevisions.length === 0 ? (
              <div className="py-8 text-center text-xs text-gray-500 dark:text-[#8B949E]">
                Ревизии по точке {pointCode} не найдены
              </div>
            ) : (
              filteredRevisions.map((bundle) => {
                const entered = bundle.items.filter((i) => (i.actual_qty ?? 0) > 0).length;
                const total = bundle.items.length;
                return (
                  <button
                    key={bundle.revision.id}
                    type="button"
                    onClick={() => handleSelectRevision(bundle)}
                    className="w-full text-left p-3 rounded-2xl bg-gray-50 dark:bg-[#0D1117] hover:bg-teal-50/70 dark:hover:bg-teal-950/30 border border-gray-200 dark:border-[#30363D] hover:border-teal-400/60 transition cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-gray-900 dark:text-[#F0F6FC] truncate">
                        {bundle.revision.title}
                      </span>
                      <span className="text-[11px] font-bold text-teal-600 dark:text-teal-300 flex-shrink-0">
                        Выбрать
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-[#8B949E]">
                      {formatDateRu(bundle.revision.revision_date)} · Заполнено {entered} из {total}
                    </p>
                  </button>
                );
              })
            )
          ) : activeTab === 'handover' ? (
            filteredHandovers.length === 0 ? (
              <div className="py-8 text-center text-xs text-gray-500 dark:text-[#8B949E]">
                Смены по точке {pointCode} не найдены
              </div>
            ) : (
              filteredHandovers.map((bundle) => {
                const openTasks = bundle.tasks.filter((t) => !t.is_completed).length;
                const doneCheck = bundle.checklist.filter((c) => c.is_done).length;
                return (
                  <button
                    key={bundle.handover.id}
                    type="button"
                    onClick={() => handleSelectHandover(bundle)}
                    className="w-full text-left p-3 rounded-2xl bg-gray-50 dark:bg-[#0D1117] hover:bg-amber-50/70 dark:hover:bg-amber-950/30 border border-gray-200 dark:border-[#30363D] hover:border-amber-400/60 transition cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-gray-900 dark:text-[#F0F6FC] truncate">
                        Смена {formatHandoverDateRu(bundle.handover.shift_date)}
                      </span>
                      <span className="text-[11px] font-bold text-amber-600 dark:text-amber-300 flex-shrink-0">
                        {bundle.handover.is_acknowledged ? 'Принята' : 'Открыта'}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-[#8B949E] truncate">
                      {bundle.handover.from_employee || 'Не указан'} →{' '}
                      {bundle.handover.to_employee || 'Сменщик'} · Чек-лист {doneCheck}/
                      {bundle.checklist.length} · Задач: {openTasks}
                    </p>
                  </button>
                );
              })
            )
          ) : bookingMode === 'list' ? (
            filteredBookings.length === 0 ? (
              <div className="py-6 text-center space-y-2.5">
                <p className="text-xs text-gray-500 dark:text-[#8B949E]">
                  Активных броней по точке {pointCode} пока нет
                </p>
                <button
                  type="button"
                  onClick={() => setBookingMode('quick')}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Заполнить карточку брони</span>
                </button>
              </div>
            ) : (
              filteredBookings.map((b) => {
                const table = b.table_id ? tableLabelMap.get(b.table_id) : undefined;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleSelectExistingBooking(b)}
                    className="w-full text-left p-3 rounded-2xl bg-gray-50 dark:bg-[#0D1117] hover:bg-blue-50/70 dark:hover:bg-blue-950/30 border border-gray-200 dark:border-[#30363D] hover:border-blue-400/60 transition cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-gray-900 dark:text-[#F0F6FC] truncate">
                        {b.guest_name} · {b.party_size} гост.
                      </span>
                      <span className="text-[11px] font-bold text-blue-600 dark:text-blue-300 flex-shrink-0">
                        {formatDateRu(b.date)} · {b.start_time.slice(0, 5)}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-[#8B949E] truncate">
                      {table
                        ? `Стол ${table.label} (${BOOKING_ZONE_LABELS[table.zone]})`
                        : 'Стол не назначен'}
                      {b.notes ? ` · ${b.notes}` : ''}
                    </p>
                  </button>
                );
              })
            )
          ) : (
            <form onSubmit={handleAttachQuickBooking} className="space-y-2.5 pt-1">
              {quickBookingError && (
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-600 dark:text-rose-300">
                  {quickBookingError}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-gray-600 dark:text-[#8B949E] mb-1">
                  Имя гостя *
                </label>
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Например: Анна Смирнова"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs font-medium text-gray-900 dark:text-[#F0F6FC] focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-[#8B949E] mb-1">
                    Дата
                  </label>
                  <input
                    type="date"
                    value={bookingDate}
                    onChange={(e) => setBookingDate(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 py-2 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs font-medium text-gray-900 dark:text-[#F0F6FC] focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-[#8B949E] mb-1">
                    Время
                  </label>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 py-2 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs font-medium text-gray-900 dark:text-[#F0F6FC] focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-[#8B949E] mb-1">
                    Гостей
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={40}
                    value={guestsCount}
                    onChange={(e) => setGuestsCount(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 py-2 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs font-medium text-gray-900 dark:text-[#F0F6FC] focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {bookingTables.length > 0 ? (
                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 dark:text-[#8B949E] mb-1">
                      Стол / Зона
                    </label>
                    <select
                      value={selectedTableId}
                      onChange={(e) => setSelectedTableId(e.target.value)}
                      className="w-full min-h-[40px] px-2.5 py-2 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs font-medium text-gray-900 dark:text-[#F0F6FC] focus:outline-none focus:border-blue-500"
                    >
                      <option value="">Без стола</option>
                      {bookingTables.map((tbl) => (
                        <option key={tbl.id} value={tbl.id}>
                          {tbl.label} ({BOOKING_ZONE_LABELS[tbl.zone]} · {tbl.seats} м.)
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 dark:text-[#8B949E] mb-1">
                      Стол / Зона
                    </label>
                    <input
                      type="text"
                      value={customTableLabel}
                      onChange={(e) => setCustomTableLabel(e.target.value)}
                      placeholder="Стол 4 / У окна"
                      className="w-full min-h-[40px] px-2.5 py-2 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs font-medium text-gray-900 dark:text-[#F0F6FC] focus:outline-none focus:border-blue-500"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-[#8B949E] mb-1">
                    Телефон
                  </label>
                  <input
                    type="tel"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    placeholder="+7 999..."
                    className="w-full min-h-[40px] px-2.5 py-2 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs font-medium text-gray-900 dark:text-[#F0F6FC] focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-600 dark:text-[#8B949E] mb-1">
                  Комментарий для команды
                </label>
                <input
                  type="text"
                  value={bookingNotes}
                  onChange={(e) => setBookingNotes(e.target.value)}
                  placeholder="Например: VIP, детский стульчик, десерт к 20:00"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs font-medium text-gray-900 dark:text-[#F0F6FC] focus:outline-none focus:border-blue-500"
                />
              </div>

              <button
                type="button"
                onClick={() => setAlsoSaveToBookings((prev) => !prev)}
                className="w-full min-h-[38px] px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] flex items-center justify-between gap-2 text-xs font-medium text-gray-700 dark:text-[#F0F6FC] cursor-pointer"
              >
                <span>Также создать запись в «Бронировании»</span>
                <span
                  className={`w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 ${
                    alsoSaveToBookings
                      ? 'bg-blue-600 border-blue-500 text-white'
                      : 'border-gray-300 dark:border-[#30363D]'
                  }`}
                >
                  {alsoSaveToBookings && <Check className="w-3.5 h-3.5" />}
                </span>
              </button>

              <button
                type="submit"
                disabled={isCreatingBooking}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 transition cursor-pointer"
              >
                {isCreatingBooking && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Прикрепить бронь в чат</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
