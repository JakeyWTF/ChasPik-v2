import React, { useMemo, useRef, useState } from 'react';
import { Move, Plus, Sparkles, Trash2, Users, X } from 'lucide-react';
import {
  BOOKING_ZONE_LABELS,
  type Booking,
  type BookingTable,
  type CreateBookingTableInput,
  type TableShape,
  type TableZone,
} from '../../types/booking';
import { buildShiftTimeSlots, computeTableLiveState } from './bookingUtils';

interface FloorPlanViewProps {
  tables: BookingTable[];
  bookingsForDate: Booking[];
  openHour: number;
  closeHour: number;
  selectedTime: string;
  onSelectTime: (t: string) => void;
  selectedTableId: string | null;
  onSelectTable: (table: BookingTable) => void;
  onMoveTable: (tableId: string, posX: number, posY: number) => Promise<void>;
  onCreateTable: (input: CreateBookingTableInput) => Promise<void>;
  onDeleteTable: (tableId: string) => Promise<void>;
  onOpenNewBooking: (prefillTableId?: string, prefillTime?: string) => void;
  onGoToSettings: () => void;
  onSeedSampleData: () => Promise<void>;
}

export const FloorPlanView: React.FC<FloorPlanViewProps> = ({
  tables,
  bookingsForDate,
  openHour,
  closeHour,
  selectedTime,
  onSelectTime,
  selectedTableId,
  onSelectTable,
  onMoveTable,
  onCreateTable,
  onDeleteTable,
  onOpenNewBooking,
  onGoToSettings,
  onSeedSampleData,
}) => {
  const [zoneFilter, setZoneFilter] = useState<'all' | TableZone>('all');
  const [editLayout, setEditLayout] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragCoords, setDragCoords] = useState<{ x: number; y: number } | null>(null);
  const [showAddTable, setShowAddTable] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newZone, setNewZone] = useState<TableZone>('main');
  const [newSeats, setNewSeats] = useState(4);
  const [newShape, setNewShape] = useState<TableShape>('rect');
  const [creatingTable, setCreatingTable] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const timeSlots = useMemo(() => buildShiftTimeSlots(openHour, closeHour), [openHour, closeHour]);

  const activeTables = useMemo(
    () =>
      tables
        .filter((t) => t.is_active)
        .filter((t) => (zoneFilter === 'all' ? true : t.zone === zoneFilter)),
    [tables, zoneFilter]
  );

  const updateDragFromClient = (clientX: number, clientY: number) => {
    if (!canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const rawX = ((clientX - rect.left) / rect.width) * 100;
    const rawY = ((clientY - rect.top) / rect.height) * 100;
    const clampedX = Math.max(4, Math.min(96, rawX));
    const clampedY = Math.max(5, Math.min(95, rawY));
    setDragCoords({ x: clampedX, y: clampedY });
  };

  const handlePointerDown = (e: React.PointerEvent, table: BookingTable) => {
    if (!editLayout) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore pointer capture failure on synthetic events
    }
    setDraggingId(table.id);
    setDragCoords({ x: table.pos_x, y: table.pos_y });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!editLayout || !draggingId) return;
    e.preventDefault();
    updateDragFromClient(e.clientX, e.clientY);
  };

  const handlePointerUp = async () => {
    if (!editLayout || !draggingId || !dragCoords) {
      setDraggingId(null);
      setDragCoords(null);
      return;
    }
    const idToSave = draggingId;
    const coords = dragCoords;
    setDraggingId(null);
    setDragCoords(null);
    await onMoveTable(idToSave, coords.x, coords.y);
  };

  const handleAddTableSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim()) return;
    setCreatingTable(true);
    try {
      const targetZone = zoneFilter === 'all' ? newZone : zoneFilter;
      await onCreateTable({
        label: newLabel,
        zone: targetZone,
        seats: newSeats,
        shape: newShape,
        pos_x: 50,
        pos_y: 50,
      });
      setNewLabel('');
      setNewSeats(4);
      setShowAddTable(false);
    } finally {
      setCreatingTable(false);
    }
  };

  const handleSeedClick = async () => {
    setSeeding(true);
    try {
      await onSeedSampleData();
    } finally {
      setSeeding(false);
    }
  };

  if (tables.length === 0) {
    return (
      <div className="bg-[#141518] border border-white/[0.08] rounded-2xl p-6 text-center space-y-4">
        <p className="text-lg font-bold text-[#F4F4F6]">План зала пока пуст</p>
        <p className="text-xs text-[#8E929B] max-w-md mx-auto">
          Добавьте первый стол вручную или заполните зал готовыми демо-данными (12 столов и
          тестовая бронь).
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleSeedClick()}
            disabled={seeding}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0D2821] border border-[#10B981]/40 text-[#34D399] text-xs font-bold hover:bg-[#10B981]/20 disabled:opacity-60 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            {seeding ? 'Загружаем...' : 'Заполнить демо-данными'}
          </button>
          <button
            type="button"
            onClick={() => setShowAddTable((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#10B981] text-[#051811] text-xs font-bold hover:bg-[#34D399] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Добавить стол
          </button>
          <button
            type="button"
            onClick={onGoToSettings}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1E6BFF] text-white text-xs font-bold hover:bg-[#3B82F6] cursor-pointer"
          >
            Настройки точки
          </button>
        </div>

        {showAddTable && (
          <form
            onSubmit={handleAddTableSubmit}
            className="mt-3 p-3.5 rounded-2xl bg-[#181A1F] border border-white/[0.1] grid grid-cols-2 gap-2 text-left"
          >
            <input
              type="text"
              required
              maxLength={20}
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Номер (С-01)"
              className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-[#F4F4F6]"
            />
            <select
              value={newZone}
              onChange={(e) => setNewZone(e.target.value as TableZone)}
              className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-2 py-2 text-xs text-[#F4F4F6]"
            >
              {(['main', 'bar', 'vip', 'terrace'] as const).map((z) => (
                <option key={z} value={z}>
                  {BOOKING_ZONE_LABELS[z]}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              max={24}
              value={newSeats}
              onChange={(e) => setNewSeats(Number(e.target.value))}
              className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-[#F4F4F6]"
            />
            <select
              value={newShape}
              onChange={(e) => setNewShape(e.target.value as TableShape)}
              className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-2 py-2 text-xs text-[#F4F4F6]"
            >
              <option value="rect">Прямоуг.</option>
              <option value="round">Круглый</option>
              <option value="booth">Диван</option>
              <option value="bar_stool">Барный</option>
            </select>
            <button
              type="submit"
              disabled={creatingTable}
              className="col-span-2 px-3 py-2 rounded-xl bg-[#10B981] text-[#051811] text-xs font-bold"
            >
              {creatingTable ? 'Добавляем...' : 'Создать стол'}
            </button>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Zone Filter + Controls */}
      <div className="space-y-2.5">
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

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 bg-[#141518] border border-white/[0.08] rounded-xl px-2.5 py-1.5">
            <span className="text-[11px] text-[#8E929B]">Срез:</span>
            <select
              value={selectedTime}
              onChange={(e) => onSelectTime(e.target.value)}
              className="bg-transparent text-xs font-mono font-semibold text-[#F4F4F6] focus:outline-none"
            >
              {timeSlots.map((slot) => (
                <option key={slot} value={slot} className="bg-[#141518]">
                  {slot}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowAddTable((v) => !v)}
              className={`min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                showAddTable
                  ? 'bg-[#10B981] text-[#051811] border-[#10B981]'
                  : 'bg-[#141518] border-white/[0.08] text-[#D1D5DB] hover:border-white/25'
              }`}
            >
              {showAddTable ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              Стол
            </button>

            <button
              type="button"
              onClick={() => setEditLayout((v) => !v)}
              className={`min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                editLayout
                  ? 'bg-[#FF6B1A] text-white border-[#FF6B1A]'
                  : 'bg-[#141518] border-white/[0.08] text-[#8E929B] hover:text-[#F4F4F6]'
              }`}
            >
              <Move className="w-3.5 h-3.5" />
              {editLayout ? 'Готово' : 'Расстановка'}
            </button>
          </div>
        </div>
      </div>

      {/* Quick Inline Table Creator */}
      {showAddTable && (
        <form
          onSubmit={handleAddTableSubmit}
          className="bg-[#141518] border border-white/[0.12] rounded-2xl p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#F4F4F6]">Новый стол на схему</span>
            <span className="text-[11px] text-[#8E929B]">
              После добавления перетащите в режиме «Расстановка»
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              required
              maxLength={20}
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Номер (С-06)"
              className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-[#F4F4F6]"
            />
            <select
              value={zoneFilter === 'all' ? newZone : zoneFilter}
              onChange={(e) => setNewZone(e.target.value as TableZone)}
              className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-2.5 py-2 text-xs text-[#F4F4F6]"
            >
              {(['main', 'bar', 'vip', 'terrace'] as const).map((z) => (
                <option key={z} value={z}>
                  {BOOKING_ZONE_LABELS[z]}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              max={24}
              value={newSeats}
              onChange={(e) => setNewSeats(Number(e.target.value))}
              placeholder="Мест"
              className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-[#F4F4F6]"
            />
            <select
              value={newShape}
              onChange={(e) => setNewShape(e.target.value as TableShape)}
              className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-2.5 py-2 text-xs text-[#F4F4F6]"
            >
              <option value="rect">Прямоугольный</option>
              <option value="round">Круглый</option>
              <option value="booth">Диван / Ложа</option>
              <option value="bar_stool">Барный</option>
            </select>
            <button
              type="submit"
              disabled={creatingTable}
              className="col-span-2 px-3 py-2 rounded-xl bg-[#10B981] text-[#051811] text-xs font-bold hover:bg-[#34D399] disabled:opacity-60"
            >
              {creatingTable ? 'Добавляем...' : 'Добавить стол'}
            </button>
          </div>
        </form>
      )}

      {/* Mode Hint */}
      <div className="flex items-center justify-between px-1 text-[11px] text-[#8E929B]">
        <span>
          {editLayout
            ? 'Перетаскивайте столы по схеме (координаты сохраняются автоматически)'
            : 'Нажмите на стол, чтобы открыть бронь или посадить гостей'}
        </span>
        <span className="font-mono shrink-0">Столов: {activeTables.length}</span>
      </div>

      {/* Floor Plan Canvas */}
      <div
        ref={canvasRef}
        onPointerMove={handlePointerMove}
        onPointerUp={() => void handlePointerUp()}
        onPointerCancel={() => void handlePointerUp()}
        className={`relative w-full h-[430px] bg-[#141518] border ${
          editLayout ? 'border-[#FF6B1A]/50 touch-none' : 'border-white/[0.08]'
        } rounded-2xl overflow-hidden select-none`}
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.06) 1px, transparent 0)',
          backgroundSize: '22px 22px',
        }}
      >
        {activeTables.map((table) => {
          const live = computeTableLiveState(table.id, bookingsForDate, selectedTime, openHour);
          const isDragging = draggingId === table.id;
          const posX = isDragging && dragCoords ? dragCoords.x : table.pos_x;
          const posY = isDragging && dragCoords ? dragCoords.y : table.pos_y;
          const isSelected = selectedTableId === table.id;

          const stateStyles = {
            free: 'border-[#10B981]/50 bg-[#0D211B] hover:border-[#10B981]',
            seated: 'border-[#FF6B1A] bg-[#24150B]',
            reserved: 'border-[#1E6BFF]/80 bg-[#0F1B36]',
            soon: 'border-[#F59E0B]/75 bg-[#241C0B]',
          }[live.kind];

          const badgeTextColor = {
            free: 'text-[#34D399]',
            seated: 'text-[#FF8A47]',
            reserved: 'text-[#93C5FD]',
            soon: 'text-[#FCD34D]',
          }[live.kind];

          const shapeClasses =
            table.shape === 'round'
              ? 'rounded-full w-[56px] h-[56px]'
              : table.shape === 'booth'
                ? 'rounded-xl w-[72px] h-[50px]'
                : table.shape === 'bar_stool'
                  ? 'rounded-lg w-[50px] h-[46px]'
                  : 'rounded-xl w-[64px] h-[50px]';

          return (
            <div
              key={table.id}
              style={{
                left: `${posX}%`,
                top: `${posY}%`,
                transform: 'translate(-50%, -50%)',
                zIndex: isDragging ? 30 : isSelected ? 20 : 10,
              }}
              className="absolute"
            >
              <button
                type="button"
                onPointerDown={(e) => handlePointerDown(e, table)}
                onClick={() => {
                  if (!editLayout) {
                    onSelectTable(table);
                  }
                }}
                className={`${shapeClasses} border ${stateStyles} ${
                  isSelected ? 'ring-2 ring-[#1E6BFF] ring-offset-2 ring-offset-[#141518]' : ''
                } ${
                  editLayout ? 'cursor-grab active:cursor-grabbing touch-none' : 'cursor-pointer'
                } transition-colors duration-150 flex flex-col items-center justify-center px-1 text-center`}
              >
                <span className="font-mono text-[11px] font-bold text-[#F4F4F6] leading-none">
                  {table.label}
                </span>
                <span className="inline-flex items-center gap-0.5 text-[9px] text-[#A2A6B0] font-mono mt-0.5 leading-none">
                  <Users className="w-2.5 h-2.5" />
                  {table.seats}
                </span>
                <span
                  className={`text-[9px] font-semibold leading-none mt-1 max-w-full truncate ${badgeTextColor}`}
                >
                  {live.kind === 'free'
                    ? 'Свободен'
                    : live.kind === 'seated'
                      ? 'Занят'
                      : live.kind === 'soon'
                        ? `${live.nextBooking?.start_time}`
                        : `${live.activeBooking?.start_time}`}
                </span>
              </button>

              {editLayout && (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    void onDeleteTable(table.id);
                  }}
                  title={`Удалить стол ${table.label}`}
                  className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-[#EF4444] text-white flex items-center justify-center shadow-md hover:bg-[#DC2626]"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Legend + Quick Book */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#8E929B]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded border border-[#10B981]/60 bg-[#0D211B]" />
            Свободен
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded border border-[#F59E0B]/70 bg-[#241C0B]" />
            Скоро
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded border border-[#1E6BFF]/75 bg-[#0F1B36]" />
            Бронь
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded border border-[#FF6B1A] bg-[#24150B]" />
            Занят
          </span>
        </div>
        <button
          type="button"
          onClick={() => onOpenNewBooking(undefined, selectedTime)}
          className="text-xs font-semibold text-[#1E6BFF] hover:text-[#60A5FA] whitespace-nowrap"
        >
          + Бронь на {selectedTime}
        </button>
      </div>
    </div>
  );
};
