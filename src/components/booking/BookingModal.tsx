import React, { useMemo, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import {
  BOOKING_SOURCE_LABELS,
  BOOKING_ZONE_LABELS,
  type Booking,
  type BookingSource,
  type BookingTable,
} from '../../types/booking';
import {
  buildShiftTimeSlots,
  formatBookingEndTime,
  hasBookingTimeOverlap,
  type BookingGuestProfile,
} from './bookingUtils';

export interface BookingModalSavePayload {
  id?: string;
  table_id: string;
  guest_id?: string | null;
  guest_name: string;
  guest_phone: string;
  party_size: number;
  date: string;
  start_time: string;
  duration_minutes: number;
  source: BookingSource;
  deposit: number;
  notes: string;
}

interface BookingModalProps {
  tables: BookingTable[];
  guests: BookingGuestProfile[];
  allBookings: Booking[];
  openHour: number;
  closeHour: number;
  defaultDuration: number;
  initialDate: string;
  initialTableId?: string;
  initialTime?: string;
  initialGuest?: BookingGuestProfile | null;
  editingBooking?: Booking | null;
  onClose: () => void;
  onSave: (payload: BookingModalSavePayload) => Promise<void>;
}

export const BookingModal: React.FC<BookingModalProps> = ({
  tables,
  guests,
  allBookings,
  openHour,
  closeHour,
  defaultDuration,
  initialDate,
  initialTableId,
  initialTime,
  initialGuest,
  editingBooking,
  onClose,
  onSave,
}) => {
  const activeTables = useMemo(() => tables.filter((t) => t.is_active), [tables]);
  const timeSlots = useMemo(() => buildShiftTimeSlots(openHour, closeHour), [openHour, closeHour]);

  const [tableId, setTableId] = useState(
    editingBooking?.table_id || initialTableId || activeTables[0]?.id || ''
  );
  const [guestId, setGuestId] = useState(editingBooking?.guest_id || initialGuest?.id || '');
  const [guestName, setGuestName] = useState(
    editingBooking?.guest_name || initialGuest?.name || ''
  );
  const [guestPhone, setGuestPhone] = useState(
    editingBooking?.guest_phone || initialGuest?.phone || '+7 '
  );
  const [partySize, setPartySize] = useState(editingBooking?.party_size || 2);
  const [date, setDate] = useState(editingBooking?.date || initialDate);
  const [startTime, setStartTime] = useState(
    editingBooking?.start_time || initialTime || timeSlots[0] || '19:30'
  );
  const [durationMinutes, setDurationMinutes] = useState(
    editingBooking?.duration_minutes || defaultDuration
  );
  const [source, setSource] = useState<BookingSource>(
    editingBooking?.source || (initialGuest?.vip ? 'vip_concierge' : 'phone')
  );
  const [deposit, setDeposit] = useState(editingBooking?.deposit || 0);
  const [notes, setNotes] = useState(editingBooking?.notes || initialGuest?.notes || '');
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const conflicts = useMemo(() => {
    const activeStatuses = new Set(['pending', 'confirmed', 'seated']);
    return allBookings.filter(
      (b) =>
        b.id !== editingBooking?.id &&
        b.date === date &&
        b.table_id === tableId &&
        activeStatuses.has(b.status) &&
        hasBookingTimeOverlap(startTime, durationMinutes, b.start_time, b.duration_minutes, openHour)
    );
  }, [allBookings, editingBooking?.id, date, tableId, startTime, durationMinutes, openHour]);

  const freeAlternativeTables = useMemo(() => {
    const activeStatuses = new Set(['pending', 'confirmed', 'seated']);
    return activeTables.filter((t) => {
      if (t.id === tableId || t.seats < partySize) return false;
      const busy = allBookings.some(
        (b) =>
          b.id !== editingBooking?.id &&
          b.date === date &&
          b.table_id === t.id &&
          activeStatuses.has(b.status) &&
          hasBookingTimeOverlap(startTime, durationMinutes, b.start_time, b.duration_minutes, openHour)
      );
      return !busy;
    });
  }, [activeTables, tableId, partySize, allBookings, editingBooking?.id, date, startTime, durationMinutes, openHour]);

  const handleSelectKnownGuest = (selectedId: string) => {
    setGuestId(selectedId);
    const found = guests.find((g) => g.id === selectedId);
    if (found) {
      setGuestName(found.name);
      setGuestPhone(found.phone);
      if (found.vip) setSource('vip_concierge');
      if (!notes && found.notes) setNotes(found.notes);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tableId || !guestName.trim() || guestPhone.trim().length < 3) return;
    setSubmitError('');
    setSaving(true);
    try {
      await onSave({
        id: editingBooking?.id,
        table_id: tableId,
        guest_id: guestId || null,
        guest_name: guestName,
        guest_phone: guestPhone,
        party_size: partySize,
        date,
        start_time: startTime,
        duration_minutes: durationMinutes,
        source,
        deposit,
        notes,
      });
      onClose();
    } catch (err: any) {
      setSubmitError(err?.message || 'Не удалось сохранить бронь');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => !saving && onClose()}
    >
      <div
        className="w-full max-w-md bg-[#141518] border-t sm:border border-white/[0.12] rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="text-base font-bold text-[#F4F4F6]">
            {editingBooking ? 'Редактировать бронь' : 'Новое бронирование'}
          </h2>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="p-2 rounded-xl text-[#8E929B] hover:text-white hover:bg-white/[0.06]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 max-h-[82vh] overflow-y-auto">
          {submitError && (
            <div className="p-3 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs text-[#FCA5A5] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          {guests.length > 0 && !editingBooking && (
            <label className="block space-y-1">
              <span className="text-xs text-[#8E929B]">Выбрать из базы гостей (опционально)</span>
              <select
                value={guestId}
                onChange={(e) => handleSelectKnownGuest(e.target.value)}
                className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2.5 text-xs text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
              >
                <option value="">Новый или разовый гость</option>
                {guests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.phone}){g.vip ? ' · VIP' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs text-[#8E929B]">Имя гостя</span>
              <input
                type="text"
                required
                maxLength={100}
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Например, Алексей"
                className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2.5 text-xs text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[#8E929B]">Телефон</span>
              <input
                type="text"
                required
                minLength={3}
                maxLength={32}
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2.5 text-xs font-mono text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs text-[#8E929B]">Дата</span>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-2.5 py-2.5 text-xs font-mono text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[#8E929B]">Начало</span>
              <select
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-2.5 py-2.5 text-xs font-mono text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
              >
                {timeSlots.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[#8E929B]">Длительность</span>
              <select
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-2.5 py-2.5 text-xs font-mono text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
              >
                <option value={60}>1 ч (60 мин)</option>
                <option value={90}>1.5 ч (90 мин)</option>
                <option value={120}>2 ч (120 мин)</option>
                <option value={150}>2.5 ч (150 мин)</option>
                <option value={180}>3 ч (180 мин)</option>
                <option value={240}>4 ч (240 мин)</option>
                <option value={300}>5 ч (300 мин)</option>
                <option value={360}>6 ч (360 мин)</option>
                <option value={480}>8 ч (480 мин)</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[#8E929B]">Персон</span>
              <input
                type="number"
                min={1}
                max={30}
                value={partySize}
                onChange={(e) => setPartySize(Number(e.target.value))}
                className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2.5 text-xs font-mono text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1 sm:col-span-1">
              <span className="text-xs text-[#8E929B]">Стол</span>
              <select
                required
                value={tableId}
                onChange={(e) => setTableId(e.target.value)}
                className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2.5 text-xs text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
              >
                {activeTables.length === 0 ? (
                  <option value="">Нет активных столов</option>
                ) : (
                  activeTables.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label} · {BOOKING_ZONE_LABELS[t.zone]} ({t.seats} м.)
                    </option>
                  ))
                )}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[#8E929B]">Источник</span>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as BookingSource)}
                className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2.5 text-xs text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
              >
                {(['phone', 'walk_in', 'web', 'vip_concierge'] as const).map((s) => (
                  <option key={s} value={s}>
                    {BOOKING_SOURCE_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[#8E929B]">Депозит (₽)</span>
              <input
                type="number"
                min={0}
                max={1000000}
                step={500}
                value={deposit}
                onChange={(e) => setDeposit(Number(e.target.value))}
                className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2.5 text-xs font-mono text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
              />
            </label>
          </div>

          {conflicts.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-[#EF4444]/10 border border-[#EF4444]/40 space-y-2">
              <div className="flex items-start gap-2 text-xs text-[#FCA5A5]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Пересечение по времени:</span> стол уже занят
                  бронью {conflicts[0].guest_name} ({conflicts[0].start_time}–
                  {formatBookingEndTime(conflicts[0].start_time, conflicts[0].duration_minutes, openHour)}).
                </div>
              </div>
              {freeAlternativeTables.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pl-6">
                  <span className="text-[11px] text-[#8E929B]">Свободные на это время:</span>
                  {freeAlternativeTables.slice(0, 5).map((alt) => (
                    <button
                      key={alt.id}
                      type="button"
                      onClick={() => setTableId(alt.id)}
                      className="px-2.5 py-1 rounded-lg bg-[#0B0B0D] border border-white/15 text-[11px] font-mono text-[#F4F4F6] hover:border-[#10B981]"
                    >
                      {alt.label} ({alt.seats} м.)
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-xs text-[#8E929B]">Пожелания и заметки</span>
            <textarea
              rows={2}
              maxLength={400}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Аллергии, повод, предпочтения по подаче..."
              className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2.5 text-xs text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
            />
          </label>

          <div className="pt-2 flex items-center justify-end gap-3 border-t border-white/[0.08]">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs text-[#8E929B] hover:text-white"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={saving || conflicts.length > 0 || !tableId}
              className="px-5 py-2.5 rounded-xl bg-[#1E6BFF] text-white text-xs font-bold hover:bg-[#3B82F6] disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Сохраняем...' : editingBooking ? 'Сохранить' : 'Создать бронь'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
