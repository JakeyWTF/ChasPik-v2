import { Check, ClipboardList, MessageSquare, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  HANDOVER_CHECKLIST_CATEGORIES,
  HandoverChecklistCategory,
  ShiftHandoverChecklistItem,
} from '../../types/handover';

interface HandoverChecklistCardProps {
  items: ShiftHandoverChecklistItem[];
  isCustomTemplate: boolean;
  onToggleItem: (itemId: string, nextDone: boolean) => void;
  onUpdateComment: (itemId: string, comment: string) => void;
  onAddItem: (payload: {
    title: string;
    category: HandoverChecklistCategory;
    saveToTemplate: boolean;
  }) => void;
  onDeleteItem: (itemId: string) => void;
  onResetTemplate: () => void;
}

const CATEGORY_LABEL_MAP: Record<string, string> = {
  касса: 'Касса',
  ключи: 'Ключи',
  'зал/бар/кухня': 'Зал / Бар / Кухня',
  безопасность: 'Безопасность',
};

export function HandoverChecklistCard({
  items,
  isCustomTemplate,
  onToggleItem,
  onUpdateComment,
  onAddItem,
  onDeleteItem,
  onResetTemplate,
}: HandoverChecklistCardProps) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | HandoverChecklistCategory>('all');
  const [expandedCommentIds, setExpandedCommentIds] = useState<Record<string, boolean>>({});
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<HandoverChecklistCategory>('зал/бар/кухня');
  const [saveToTemplate, setSaveToTemplate] = useState(true);

  const sortedItems = useMemo(
    () => [...items].sort((a, b) => a.sort_order - b.sort_order),
    [items]
  );

  const doneCount = useMemo(
    () => sortedItems.filter((item) => item.is_done).length,
    [sortedItems]
  );
  const totalCount = sortedItems.length;
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const filteredItems = useMemo(() => {
    if (categoryFilter === 'all') return sortedItems;
    return sortedItems.filter((item) => item.category === categoryFilter);
  }, [sortedItems, categoryFilter]);

  const toggleCommentEditor = (itemId: string) => {
    setExpandedCommentIds((prev) => ({
      ...prev,
      [itemId]: !prev[itemId],
    }));
  };

  const handleSubmitNewItem = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTitle.trim();
    if (!clean) return;
    onAddItem({
      title: clean,
      category: newCategory,
      saveToTemplate,
    });
    setNewTitle('');
    setIsAddOpen(false);
  };

  return (
    <section
      aria-label="Чек-лист закрытия смены"
      className="bg-[#161B22] border border-[#30363D] rounded-2xl p-3.5 space-y-3"
    >
      {/* Header & progress */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-[#10B981] shrink-0" />
            <h2 className="text-sm font-semibold text-[#F0F6FC]">Чек-лист закрытия смены</h2>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="tabular-nums font-semibold text-[#10B981]">
              {doneCount} / {totalCount} выполнено
            </span>
            {isCustomTemplate && (
              <button
                type="button"
                onClick={onResetTemplate}
                title="Сбросить шаблон точки к базовому списку"
                className="inline-flex items-center gap-1 text-[11px] text-[#8B949E] hover:text-[#F0F6FC] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Сброс шаблона</span>
              </button>
            )}
          </div>
        </div>

        <div className="h-1.5 w-full rounded-full bg-[#0D1117] overflow-hidden border border-[#21262D]">
          <div
            className="h-full bg-[#10B981] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div
        className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar"
        role="tablist"
        aria-label="Фильтр чек-листа по категориям"
      >
        <button
          type="button"
          onClick={() => setCategoryFilter('all')}
          className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
            categoryFilter === 'all'
              ? 'bg-[#2563EB] text-white'
              : 'bg-[#0D1117] text-[#8B949E] hover:text-[#F0F6FC]'
          }`}
        >
          Все ({totalCount})
        </button>
        {HANDOVER_CHECKLIST_CATEGORIES.map((cat) => {
          const catCount = sortedItems.filter((i) => i.category === cat.id).length;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                categoryFilter === cat.id
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-[#0D1117] text-[#8B949E] hover:text-[#F0F6FC]'
              }`}
            >
              {cat.label} ({catCount})
            </button>
          );
        })}
      </div>

      {/* Checklist rows */}
      {filteredItems.length === 0 ? (
        <div className="py-4 px-3 rounded-xl bg-[#0D1117] border border-[#21262D] text-center text-xs text-[#8B949E]">
          В этой категории пока нет пунктов.
        </div>
      ) : (
        <div className="space-y-2">
          {filteredItems.map((item) => {
            const isCommentOpen = Boolean(expandedCommentIds[item.id]);
            const hasComment = Boolean(item.comment.trim());
            const categoryText = CATEGORY_LABEL_MAP[item.category] || item.category;

            return (
              <div
                key={item.id}
                className={`rounded-xl border p-2.5 transition-colors ${
                  item.is_done
                    ? 'bg-[#0D1117]/70 border-[#10B981]/35'
                    : 'bg-[#0D1117] border-[#30363D]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleItem(item.id, !item.is_done)}
                    aria-label={item.is_done ? 'Снять отметку' : 'Отметить выполненным'}
                    className={`w-8 h-8 mt-0.5 rounded-lg border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      item.is_done
                        ? 'bg-[#10B981] border-[#10B981] text-[#052E1E]'
                        : 'bg-[#161B22] border-[#30363D] hover:border-[#10B981]/60 text-transparent'
                    }`}
                  >
                    <Check className="w-4 h-4 stroke-[2.5]" />
                  </button>

                  <div className="flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => onToggleItem(item.id, !item.is_done)}
                      className="w-full text-left cursor-pointer"
                    >
                      <div
                        className={`text-xs sm:text-sm leading-snug ${
                          item.is_done
                            ? 'line-through text-[#8B949E]'
                            : 'text-[#F0F6FC] font-medium'
                        }`}
                      >
                        {item.title}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-[#8B949E] mt-0.5">
                        <span>{categoryText}</span>
                        {hasComment && !isCommentOpen && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#60A5FA] truncate">{item.comment}</span>
                          </>
                        )}
                      </div>
                    </button>

                    {isCommentOpen && (
                      <div className="mt-2">
                        <input
                          type="text"
                          value={item.comment}
                          onChange={(e) => onUpdateComment(item.id, e.target.value)}
                          placeholder="Короткий комментарий по пункту..."
                          aria-label={`Комментарий к пункту ${item.title}`}
                          className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#161B22] border border-[#30363D] focus:border-[#2563EB] text-xs text-[#F0F6FC] placeholder-[#6E7681] outline-none"
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleCommentEditor(item.id)}
                      aria-label="Комментарий к пункту"
                      className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                        isCommentOpen || hasComment
                          ? 'text-[#60A5FA] bg-[#2563EB]/12'
                          : 'text-[#8B949E] hover:text-[#F0F6FC] hover:bg-[#21262D]'
                      }`}
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteItem(item.id)}
                      aria-label="Удалить пункт чек-листа"
                      className="w-8 h-8 rounded-lg text-[#8B949E] hover:text-red-400 hover:bg-red-500/10 flex items-center justify-center transition-colors cursor-pointer"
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

      {/* Add custom checklist item */}
      {!isAddOpen ? (
        <button
          type="button"
          onClick={() => setIsAddOpen(true)}
          className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#0D1117] hover:bg-[#1C2128] border border-dashed border-[#30363D] hover:border-[#2563EB] text-xs font-medium text-[#C9D1D9] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4 text-[#60A5FA]" />
          <span>Добавить свой пункт в чек-лист</span>
        </button>
      ) : (
        <form
          onSubmit={handleSubmitNewItem}
          className="p-3 rounded-xl bg-[#0D1117] border border-[#30363D] space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#F0F6FC]">Новый пункт чек-листа</span>
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              aria-label="Закрыть форму добавления пункта"
              className="w-7 h-7 rounded-lg text-[#8B949E] hover:text-[#F0F6FC] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Например: Протереть кофемолку и закрыть кран воды"
            autoFocus
            className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-[#161B22] border border-[#30363D] focus:border-[#2563EB] text-xs sm:text-sm text-[#F0F6FC] placeholder-[#6E7681] outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as HandoverChecklistCategory)}
              aria-label="Категория пункта"
              className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#161B22] border border-[#30363D] text-xs text-[#F0F6FC] outline-none"
            >
              {HANDOVER_CHECKLIST_CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-2 text-xs text-[#C9D1D9] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={saveToTemplate}
                onChange={(e) => setSaveToTemplate(e.target.checked)}
                className="w-4 h-4 accent-[#10B981] rounded"
              />
              <span>Запомнить для точки</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="min-h-[38px] px-3 rounded-lg bg-[#21262D] hover:bg-[#30363D] text-xs font-medium text-[#C9D1D9] cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={!newTitle.trim()}
              className="min-h-[38px] px-4 rounded-lg bg-[#10B981] hover:bg-[#059669] disabled:opacity-40 text-[#052E1E] text-xs font-semibold cursor-pointer"
            >
              Добавить
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
