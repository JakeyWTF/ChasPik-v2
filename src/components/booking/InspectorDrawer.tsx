import React from 'react';
import { Check, Pencil, Plus, Trash2, UserCheck, UserX, X, XCircle } from 'lucide-react';
import {
  BOOKING_SOURCE_LABELS,
  BOOKING_STATUS_LABELS,
  BOOKING_ZONE_LABELS,
  type Booking,
  type BookingStatus,
  type BookingTable,
} from '../../types/booking';
import { formatBookingEndTime, timeToServiceMinutes } from './bookingUtils';

interface InspectorDrawerProps {
  table: BookingTable | null;
  booking: Booking | null;
  bookingsForDate: Booking[];
  openHour: number;
  onClose: () => void;
  onSelectBooking: (booking: Booking) => void;
  onEditBooking: (booking: Booking) => void;
  onStatusChange: (bookingId: string, status: BookingStatus) => Promise<void>;
  onDeleteBooking: (bookingId: string) => Promise<void>;
  onDeleteTable?: (tableId: string) => Promise<void>;
  onNewBookingForTable: (tableId: string) => void;
}

export const InspectorDrawer: React.FC<InspectorDrawerProps> = ({
  table,
  booking,
  bookingsForDate,
  openHour,
  onClose,
  onSelectBooking,
  onEditBooking,
  onStatusChange,
  onDeleteBooking,
  onDeleteTable,
  onNewBookingForTable,
}) => {
  if (!table && !booking) return null;

  const targetTableId = booking?.table_id || table?.id || '';
  const tableBookings = bookingsForDate
    .filter((b) => b.table_id === targetTableId)
    .sort(
      (a, b) =>
        timeToServiceMinutes(a.start_time, openHour) -
        timeToServiceMinutes(b.start_time, openHour)
    );

  const isTerminal =
    booking &&
    (booking.status === 'completed' ||
      booking.status === 'cancelled' ||
      booking.status === 'no_show');

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex justify-end"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-md bg-[#141518] border-l border-white/[0.1] shadow-2xl flex flex-col h-full"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#10B981]">
              {table ? `${BOOKING_ZONE_LABELS[table.zone]} · ${table.seats} мест` : 'Карточка брони'}
            </p>
            <h2 className="text-lg font-bold text-[#F4F4F6]">
              {table ? `Стол ${table.label}` : booking?.guest_name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[#8E929B] hover:text-white hover:bg-white/[0.06]"
            aria-label="Закрыть панель"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 pb-24">
          {booking ? (
            <div className="space-y-4">
              <div className="bg-[#0B0B0D] border border-white/[0.08] rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-[#F4F4F6]">{booking.guest_name}</h3>
                    <p className="text-xs font-mono text-[#8E929B] mt-0.5">{booking.guest_phone}</p>
                  </div>
                  <span className="text-xs font-bold text-[#1E6BFF]">
                    {BOOKING_STATUS_LABELS[booking.status]}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/[0.06] text-xs">
                  <div>
                    <span className="text-[#737780] block">Время</span>
                    <span className="font-mono font-semibold text-[#F4F4F6]">
                      {booking.start_time}–
                      {formatBookingEndTime(booking.start_time, booking.duration_minutes, openHour)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#737780] block">Персон</span>
                    <span className="font-mono font-semibold text-[#F4F4F6]">
                      {booking.party_size}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#737780] block">Источник</span>
                    <span className="text-[#F4F4F6]">
                      {BOOKING_SOURCE_LABELS[booking.source]}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#737780] block">Депозит</span>
                    <span className="font-mono font-semibold text-[#F4F4F6]">
                      {booking.deposit > 0 ? `${booking.deposit} ₽` : 'Без депозита'}
                    </span>
                  </div>
                </div>

                {booking.notes && (
                  <div className="pt-2 border-t border-white/[0.06]">
                    <span className="text-[11px] text-[#737780] block">Заметка</span>
                    <p className="text-xs text-[#D1D5DB] mt-0.5 leading-relaxed">
                      {booking.notes}
                    </p>
                  </div>
                )}
              </div>

              {!isTerminal && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#8E929B]">Управление посадкой</p>
                  <div className="grid grid-cols-2 gap-2">
                    {booking.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => void onStatusChange(booking.id, 'confirmed')}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#0F1B36] border border-[#1E6BFF]/50 text-[#93C5FD] text-xs font-semibold hover:bg-[#1E6BFF]/25"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Подтвердить
                      </button>
                    )}

                    {(booking.status === 'pending' || booking.status === 'confirmed') && (
                      <button
                        type="button"
                        onClick={() => void onStatusChange(booking.id, 'seated')}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#10B981] text-[#051811] text-xs font-bold hover:bg-[#34D399]"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        Посадить гостей
                      </button>
                    )}

                    {booking.status === 'seated' && (
                      <button
                        type="button"
                        onClick={() => void onStatusChange(booking.id, 'completed')}
                        className="col-span-2 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#0D2821] border border-[#10B981]/50 text-[#34D399] text-xs font-bold hover:bg-[#10B981]/20"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Освободить стол (завершить)
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void onStatusChange(booking.id, 'no_show')}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-white/[0.1] text-xs text-[#FBBF24] hover:bg-white/[0.04]"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      Не пришли
                    </button>

                    <button
                      type="button"
                      onClick={() => void onStatusChange(booking.id, 'cancelled')}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-white/[0.1] text-xs text-[#F87171] hover:bg-white/[0.04]"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Отменить
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
                {!isTerminal ? (
                  <button
                    type="button"
                    onClick={() => onEditBooking(booking)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E6BFF] hover:text-[#60A5FA]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Изменить параметры
                  </button>
                ) : (
                  <span className="text-xs text-[#737780]">Запись закрыта</span>
                )}
                <button
                  type="button"
                  onClick={() => void onDeleteBooking(booking.id)}
                  className="inline-flex items-center gap-1 text-xs text-[#8E929B] hover:text-[#F87171]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Удалить
                </button>
              </div>
            </div>
          ) : null}

          {targetTableId && (
            <div className="space-y-3 pt-2 border-t border-white/[0.08]">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#8E929B]">
                  Брони на столе за смену ({tableBookings.length})
                </h3>
                <button
                  type="button"
                  onClick={() => onNewBookingForTable(targetTableId)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E6BFF] hover:text-[#60A5FA]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Забронировать
                </button>
              </div>

              {tableBookings.length === 0 ? (
                <p className="text-xs text-[#737780]">На выбранную дату стол свободен всю смену.</p>
              ) : (
                <div className="space-y-2">
                  {tableBookings.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => onSelectBooking(b)}
                      className={`w-full text-left p-3 rounded-xl border transition-colors ${
                        booking?.id === b.id
                          ? 'bg-[#0F1B36] border-[#1E6BFF]'
                          : 'bg-[#0B0B0D] border-white/[0.08] hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-bold text-[#F4F4F6]">
                          {b.start_time}–
                          {formatBookingEndTime(b.start_time, b.duration_minutes, openHour)}
                        </span>
                        <span className="text-[#8E929B]">{BOOKING_STATUS_LABELS[b.status]}</span>
                      </div>
                      <div className="text-xs text-[#D1D5DB] mt-1">
                        {b.guest_name} · <span className="font-mono">{b.party_size} г.</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {table && onDeleteTable && (
                <div className="pt-3 border-t border-white/[0.08] flex justify-end">
                  <button
                    type="button"
                    onClick={() => void onDeleteTable(table.id)}
                    className="inline-flex items-center gap-1.5 text-xs text-[#8E929B] hover:text-[#F87171] transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Удалить стол {table.label}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
