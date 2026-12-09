import React, { useMemo, useState } from 'react';
import { CalendarPlus, Pencil, Plus, Search, Star, Trash2 } from 'lucide-react';
import type { BookingGuestProfile } from './bookingUtils';

interface GuestsViewProps {
  guests: BookingGuestProfile[];
  onCreateGuest: (input: {
    name: string;
    phone: string;
    vip: boolean;
    notes: string;
  }) => void;
  onUpdateGuest: (
    guestId: string,
    input: { name: string; phone: string; vip: boolean; notes: string }
  ) => void;
  onDeleteGuest: (guestId: string) => void;
  onBookForGuest: (guest: BookingGuestProfile) => void;
}

export const GuestsView: React.FC<GuestsViewProps> = ({
  guests,
  onCreateGuest,
  onUpdateGuest,
  onDeleteGuest,
  onBookForGuest,
}) => {
  const [search, setSearch] = useState('');
  const [onlyVip, setOnlyVip] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingGuest, setEditingGuest] = useState<BookingGuestProfile | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+7 ');
  const [vip, setVip] = useState(false);
  const [notes, setNotes] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return guests
      .filter((g) => (onlyVip ? g.vip : true))
      .filter((g) => {
        if (!q) return true;
        return (
          g.name.toLowerCase().includes(q) ||
          g.phone.toLowerCase().includes(q) ||
          g.notes.toLowerCase().includes(q)
        );
      });
  }, [guests, onlyVip, search]);

  const openCreate = () => {
    setEditingGuest(null);
    setName('');
    setPhone('+7 ');
    setVip(false);
    setNotes('');
    setShowForm(true);
  };

  const openEdit = (g: BookingGuestProfile) => {
    setEditingGuest(g);
    setName(g.name);
    setPhone(g.phone);
    setVip(g.vip);
    setNotes(g.notes);
    setShowForm(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || phone.trim().length < 3) return;
    if (editingGuest) {
      onUpdateGuest(editingGuest.id, { name, phone, vip, notes });
    } else {
      onCreateGuest({ name, phone, vip, notes });
    }
    setShowForm(false);
    setEditingGuest(null);
  };

  return (
    <div className="space-y-3.5">
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[#7D818B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск гостя, телефона, заметки..."
              className="w-full bg-[#141518] border border-white/[0.1] rounded-xl pl-8 pr-3 py-2 text-xs text-[#F4F4F6] placeholder:text-[#686C75] focus:outline-none focus:border-[#1E6BFF]"
            />
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="min-h-[36px] inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#1E6BFF] text-white text-xs font-bold hover:bg-[#3B82F6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Гость
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 bg-[#141518] border border-white/[0.08] rounded-2xl">
          <button
            type="button"
            onClick={() => setOnlyVip(false)}
            className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
              !onlyVip ? 'bg-[#1E6BFF] text-white' : 'text-[#8E929B] hover:text-[#F4F4F6]'
            }`}
          >
            Все гости ({guests.length})
          </button>
          <button
            type="button"
            onClick={() => setOnlyVip(true)}
            className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
              onlyVip ? 'bg-[#FF6B1A] text-white' : 'text-[#8E929B] hover:text-[#F4F4F6]'
            }`}
          >
            VIP-гости ({guests.filter((g) => g.vip).length})
          </button>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-[#141518] border border-white/[0.12] rounded-2xl p-4 space-y-3"
        >
          <h3 className="text-sm font-bold text-[#F4F4F6]">
            {editingGuest ? 'Редактировать карточку гостя' : 'Новый гость в базе точки'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Имя и фамилия"
              className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
            />
            <input
              type="text"
              required
              minLength={3}
              maxLength={32}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+7 900 000-00-00"
              className="bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
            />
          </div>
          <label className="flex items-center gap-2.5 text-xs text-[#F4F4F6] cursor-pointer px-3 py-2 bg-[#0B0B0D] border border-white/[0.12] rounded-xl">
            <input
              type="checkbox"
              checked={vip}
              onChange={(e) => setVip(e.target.checked)}
              className="accent-[#FF6B1A] w-4 h-4"
            />
            <span>Статус VIP</span>
          </label>
          <input
            type="text"
            maxLength={400}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Предпочтения по столу, напиткам, аллергии..."
            className="w-full bg-[#0B0B0D] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-[#F4F4F6] focus:outline-none focus:border-[#1E6BFF]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-3 py-1.5 text-xs text-[#8E929B] hover:text-white"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-xl bg-[#10B981] text-[#051811] text-xs font-bold hover:bg-[#34D399]"
            >
              Сохранить
            </button>
          </div>
        </form>
      )}

      <div className="bg-[#141518] border border-white/[0.08] rounded-2xl overflow-hidden divide-y divide-white/[0.06]">
        {filtered.length === 0 ? (
          <div className="p-8 text-center space-y-1.5">
            <p className="text-sm font-semibold text-[#F4F4F6]">Список гостей пуст</p>
            <p className="text-xs text-[#8E929B]">
              Гости появляются автоматически из броней точки, либо добавьте постоянного гостя вручную.
            </p>
          </div>
        ) : (
          filtered.map((g) => (
            <div key={g.id} className="p-3.5 space-y-2 hover:bg-white/[0.02] transition-colors">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-bold text-[#F4F4F6] truncate">{g.name}</span>
                    {g.vip && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-[#FF6B1A]/15 text-[#FF8A47] font-bold">
                        <Star className="w-2.5 h-2.5 fill-[#FF6B1A]" />
                        VIP
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-mono text-[#A2A6B0] mt-0.5">
                    {g.phone} · Визитов: {g.visitsCount}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onBookForGuest(g)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1E6BFF] text-white text-xs font-semibold hover:bg-[#3B82F6] shrink-0 cursor-pointer"
                >
                  <CalendarPlus className="w-3.5 h-3.5" />
                  Бронь
                </button>
              </div>

              {g.notes && <p className="text-xs text-[#8E929B] leading-snug">{g.notes}</p>}

              <div className="flex items-center justify-between text-[11px] text-[#737780]">
                <span>{g.lastVisitDate ? `Последний визит: ${g.lastVisitDate}` : 'Без визитов'}</span>
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(g)}
                    title="Редактировать"
                    className="p-1.5 rounded-lg text-[#8E929B] hover:text-white hover:bg-white/[0.06]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteGuest(g.id)}
                    title="Удалить"
                    className="p-1.5 rounded-lg text-[#8E929B] hover:text-[#F87171] hover:bg-white/[0.06]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
