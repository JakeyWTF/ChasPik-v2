import React, { useMemo, useState } from 'react';
import {
  BOOKING_STATUS_LABELS,
  BOOKING_ZONE_LABELS,
  type Booking,
  type BookingTable,
  type TableZone,
} from '../../types/booking';
import { formatBookingEndTime, timeToServiceMinutes } from './bookingUtils';

interface TimelineViewProps {
  tables: BookingTable[];
  bookingsForDate: Booking[];
  openHour: number;
  closeHour: number;
  onSelectBooking: (booking: Booking) => void;
  onCreateAtSlot: (tableId: string, startTime: string) => void;
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  tables,
  bookingsForDate,
  openHour,
  closeHour,
  onSelectBooking,
  onCreateAtSlot,
}) => {
  const [zoneFilter, setZoneFilter] = useState<'all' | TableZone>('all');

  const hours = useMemo(() => {
    const list: number[] = [];
    for (let h = openHour; h < closeHour; h++) {
      list.push(h);
    }
    return list;
  }, [openHour, closeHour]);

  const totalMinutes = Math.max(60, (closeHour - openHour) * 60);
  const hourWidthPx = 84;
  const trackWidthPx = hours.length * hourWidthPx;

  const activeTables = useMemo(
    () =>
      tables
        .filter((t) => t.is_active)
        .filter((t) => (zoneFilter === 'all' ? true : t.zone === zoneFilter)),
    [tables, zoneFilter]
  );

  const visibleBookings = useMemo(
    () => bookingsForDate.filter((b) => b.status !== 'cancelled' && b.status !== 'no_show'),
    [bookingsForDate]
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1 p-1 bg-[#141518] border border-white/[0.08] rounded-2xl overflow-x-auto">
        {(['all', 'main', 'bar', 'vip', 'terrace'] as const).map((z) => (
          <button
            key={z}
            type="button"
            onClick={() => setZoneFilter(z)}
            className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              zoneFilter === z
                ? 'bg-[#1E6BFF] text-white'
                : 'text-[#8E929B] hover:text-[#F4F4F6]'
            }`}
          >
            {z === 'all' ? 'Все зоны' : BOOKING_ZONE_LABELS[z]}
          </button>
        ))}
      </div>

      <p className="text-[11px] text-[#8E929B] px-1">
        Нажмите на свободный слот в сетке, чтобы добавить бронь
      </p>

      <div className="bg-[#141518] border border-white/[0.08] rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <div style={{ minWidth: `${132 + trackWidthPx}px` }}>
            <div className="flex border-b border-white/[0.08] bg-[#181A1F]">
              <div className="w-[132px] shrink-0 px-3 py-2.5 text-xs font-bold text-[#8E929B] border-r border-white/[0.08] sticky left-0 bg-[#181A1F] z-10">
                Стол · Места
              </div>
              <div className="flex" style={{ width: `${trackWidthPx}px` }}>
                {hours.map((h) => (
                  <div
                    key={h}
                    style={{ width: `${hourWidthPx}px` }}
                    className="shrink-0 px-2 py-2.5 text-xs font-mono text-[#8E929B] border-r border-white/[0.05]"
                  >
                    {String(h % 24).padStart(2, '0')}:00
                  </div>
                ))}
              </div>
            </div>

            {activeTables.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#8E929B]">
                Нет активных столов в выбранной зоне.
              </div>
            ) : (
              activeTables.map((table) => {
                const rowBookings = visibleBookings.filter((b) => b.table_id === table.id);

                return (
                  <div
                    key={table.id}
                    className="flex border-b border-white/[0.06] last:border-b-0 hover:bg-white/[0.015]"
                  >
                    <div className="w-[132px] shrink-0 px-3 py-2.5 border-r border-white/[0.08] sticky left-0 bg-[#141518] z-10 flex items-center justify-between gap-1.5">
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-bold text-[#F4F4F6] truncate">
                          {table.label}
                        </div>
                        <div className="text-[10px] text-[#737780] truncate">
                          {BOOKING_ZONE_LABELS[table.zone]}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-[#8E929B] shrink-0">
                        {table.seats} м.
                      </span>
                    </div>

                    <div className="relative h-14 flex" style={{ width: `${trackWidthPx}px` }}>
                      {hours.map((h) => {
                        const hh = String(h % 24).padStart(2, '0');
                        return (
                          <button
                            key={h}
                            type="button"
                            onClick={() => onCreateAtSlot(table.id, `${hh}:00`)}
                            style={{ width: `${hourWidthPx}px` }}
                            title={`Забронировать ${table.label} на ${hh}:00`}
                            className="h-full shrink-0 border-r border-white/[0.04] hover:bg-[#1E6BFF]/10 transition-colors text-left cursor-pointer"
                          />
                        );
                      })}

                      {rowBookings.map((booking) => {
                        const startOffset =
                          timeToServiceMinutes(booking.start_time, openHour) - openHour * 60;
                        const leftPct = Math.max(0, (startOffset / totalMinutes) * 100);
                        const widthPct = Math.min(
                          100 - leftPct,
                          (booking.duration_minutes / totalMinutes) * 100
                        );

                        const blockColors =
                          booking.status === 'seated'
                            ? 'bg-[#24150B] border-[#FF6B1A] text-[#F4F4F6]'
                            : booking.status === 'completed'
                              ? 'bg-[#1D2026] border-white/15 text-[#8E929B]'
                              : booking.status === 'pending'
                                ? 'bg-[#241C0B] border-[#F59E0B]/70 text-[#FDE68A]'
                                : 'bg-[#0F1B36] border-[#1E6BFF] text-[#DBEAFE]';

                        return (
                          <button
                            key={booking.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectBooking(booking);
                            }}
                            style={{
                              left: `${leftPct}%`,
                              width: `calc(${Math.max(widthPct, 6)}% - 4px)`,
                            }}
                            title={`${booking.guest_name} · ${booking.party_size} г. · ${BOOKING_STATUS_LABELS[booking.status]}`}
                            className={`absolute top-1.5 bottom-1.5 ml-0.5 px-2 rounded-xl border ${blockColors} flex flex-col justify-center text-left overflow-hidden hover:brightness-115 transition-all cursor-pointer`}
                          >
                            <div className="flex items-center justify-between gap-1 text-[11px] font-bold truncate">
                              <span className="truncate">{booking.guest_name}</span>
                              <span className="font-mono text-[10px] opacity-85 shrink-0">
                                {booking.party_size}г
                              </span>
                            </div>
                            <div className="font-mono text-[10px] opacity-80 truncate">
                              {booking.start_time}–
                              {formatBookingEndTime(booking.start_time, booking.duration_minutes, openHour)}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
