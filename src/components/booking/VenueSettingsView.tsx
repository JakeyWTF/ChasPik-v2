import React, { useEffect, useState } from 'react';
import { Plus, Sparkles, Store, Trash2 } from 'lucide-react';
import {
  BOOKING_ZONE_LABELS,
  TABLE_SHAPE_LABELS,
  type BookingSettings,
  type BookingTable,
  type CreateBookingTableInput,
  type SaveBookingSettingsInput,
  type TableShape,
  type TableZone,
  type UpdateBookingTableInput,
} from '../../types/booking';

interface VenueSettingsViewProps {
  settings: BookingSettings;
  tables: BookingTable[];
  onSaveSettings: (updates: SaveBookingSettingsInput) => Promise<void>;
  onCreateTable: (input: CreateBookingTableInput) => Promise<void>;
  onUpdateTable: (tableId: string, input: UpdateBookingTableInput) => Promise<void>;
  onDeleteTable: (tableId: string) => Promise<void>;
  onSeedSampleData: () => Promise<void>;
}

export const VenueSettingsView: React.FC<VenueSettingsViewProps> = ({
  settings,
  tables,
  onSaveSettings,
  onCreateTable,
  onUpdateTable,
  onDeleteTable,
  onSeedSampleData,
}) => {
  const [venueName, setVenueName] = useState(settings.venue_name);
  const [city, setCity] = useState(settings.city);
  const [openHour, setOpenHour] = useState(settings.open_hour);
  const [closeHour, setCloseHour] = useState(settings.close_hour);
  const [defaultDuration, setDefaultDuration] = useState(settings.default_duration_minutes);
  const [savingVenue, setSavingVenue] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const [newLabel, setNewLabel] = useState('');
  const [newZone, setNewZone] = useState<TableZone>('main');
  const [newSeats, setNewSeats] = useState(4);
  const [newShape, setNewShape] = useState<TableShape>('rect');
  const [addingTable, setAddingTable] = useState(false);
  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    setVenueName(settings.venue_name);
    setCity(settings.city);
    setOpenHour(settings.open_hour);
    setCloseHour(settings.close_hour);
    setDefaultDuration(settings.default_duration_minutes);
  }, [settings]);

  const handleSaveVenue = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingVenue(true);
    try {
      await onSaveSettings({
        venue_name: venueName,
        city,
        open_hour: openHour,
        close_hour: closeHour,
        default_duration_minutes: defaultDuration,
      });
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2500);
    } finally {
      setSavingVenue(false);
    }
  };

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim()) return;
    setAddingTable(true);
    try {
      await onCreateTable({
        label: newLabel,
        zone: newZone,
        seats: newSeats,
        shape: newShape,
        pos_x: 50,
        pos_y: 50,
      });
      setNewLabel('');
      setNewSeats(4);
    } finally {
      setAddingTable(false);
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await onSeedSampleData();
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSaveVenue}
        className="bg-[#141518] border border-white/[0.08] rounded-2xl p-4 space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Store className="w-4 h-4 text-[#10B981]" />
            <h2 className="text-sm font-bold text-[#F4F4F6]">
              Точка {settings.point_code}
            </h2>
          </div>
          {savedToast && <span className="text-xs font-semibold text-[#10B981]">Сохранено</span>}
        </div>

        <div className="space-y-2.5">
          <label className="block space-y-1">
            <span className="text-xs text-[#8E929B]">Название заведения</span>
            <input
              type="text"
              required
              maxLength={100}
              value={venueName}
              onChange={(e) => setVenueName(e.target.value)}
              className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-[#8E929B]">Город</span>
            <input
              type="text"
              maxLength={80}
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-xs text-[#8E929B]">Открытие (час)</span>
              <input
                type="number"
                min={0}
                max={23}
                value={openHour}
                onChange={(e) => setOpenHour(Number(e.target.value))}
                className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[#8E929B]">Закрытие (26 = 02:00)</span>
              <input
                type="number"
                min={openHour + 1}
                max={28}
                value={closeHour}
                onChange={(e) => setCloseHour(Number(e.target.value))}
                className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs text-[#8E929B]">Длительность брони по умолчанию</span>
            <select
              value={defaultDuration}
              onChange={(e) => setDefaultDuration(Number(e.target.value))}
              className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
            >
              <option value={60}>60 мин</option>
              <option value={90}>90 мин</option>
              <option value={120}>120 мин</option>
              <option value={150}>150 мин</option>
              <option value={180}>180 мин</option>
              <option value={240}>240 мин</option>
              <option value={360}>360 мин</option>
              <option value={480}>480 мин</option>
            </select>
          </label>
        </div>

        <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
          {tables.length === 0 ? (
            <button
              type="button"
              onClick={() => void handleSeed()}
              disabled={seeding}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0D2821] border border-[#10B981]/35 text-[#34D399] text-xs font-semibold hover:bg-[#10B981]/20 disabled:opacity-60 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {seeding ? 'Загружаем...' : 'Демо-зал (12 столов)'}
            </button>
          ) : (
            <span />
          )}

          <button
            type="submit"
            disabled={savingVenue}
            className="px-4 py-2 rounded-xl bg-[#1E6BFF] text-white text-xs font-bold hover:bg-[#3B82F6] disabled:opacity-60 cursor-pointer"
          >
            {savingVenue ? 'Сохранение...' : 'Сохранить'}
          </button>
        </div>
      </form>

      {/* Tables Directory */}
      <div className="bg-[#141518] border border-white/[0.08] rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-white/[0.08] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#F4F4F6]">Столы зала ({tables.length})</h2>
            {tables.length === 0 && (
              <button
                type="button"
                onClick={() => void handleSeed()}
                disabled={seeding}
                className="text-xs font-semibold text-[#10B981] hover:text-[#34D399]"
              >
                Загрузить пример
              </button>
            )}
          </div>

          <form onSubmit={handleAddTable} className="grid grid-cols-2 gap-2">
            <input
              type="text"
              required
              maxLength={20}
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Номер (С-06)"
              className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
            />
            <select
              value={newZone}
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
              {(['rect', 'round', 'booth', 'bar_stool'] as const).map((s) => (
                <option key={s} value={s}>
                  {TABLE_SHAPE_LABELS[s]}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={addingTable}
              className="col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-[#10B981] text-[#051811] text-xs font-bold hover:bg-[#34D399] disabled:opacity-60"
            >
              <Plus className="w-3.5 h-3.5" />
              {addingTable ? 'Добавляем...' : 'Добавить стол'}
            </button>
          </form>
        </div>

        <div className="divide-y divide-white/[0.06]">
          {tables.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#8E929B]">
              На точке пока нет столов. Добавьте стол или загрузите демо-зал.
            </div>
          ) : (
            tables.map((t) => (
              <div
                key={t.id}
                className="px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-white/[0.02]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#F4F4F6]">{t.label}</span>
                    <span className="text-[11px] text-[#A2A6B0]">
                      {BOOKING_ZONE_LABELS[t.zone]}
                    </span>
                    <span className="font-mono text-[11px] text-[#8E929B]">{t.seats} м.</span>
                  </div>
                  <div className="text-[10px] text-[#737780]">
                    {TABLE_SHAPE_LABELS[t.shape]} · ({t.pos_x}%, {t.pos_y}%)
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-semibold px-2 py-1 rounded-lg text-[#10B981] bg-[#10B981]/10">
                    Активен
                  </span>
                  <button
                    type="button"
                    onClick={() => void onDeleteTable(t.id)}
                    className="p-1.5 rounded-lg text-[#8E929B] hover:text-[#F87171] hover:bg-white/[0.06]"
                    title="Удалить стол"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
