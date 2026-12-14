import { CalendarDays, CheckCircle2, ChevronRight, Clock, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { formatHandoverDateRu, formatHandoverDateTimeRu } from '../../data/handoverDefaults';
import { ShiftHandoverBundle } from '../../types/handover';

interface HandoverHistoryListProps {
  bundles: ShiftHandoverBundle[];
  activeHandoverId: string;
  onSelectHandover: (handoverId: string) => void;
  onDeleteHandover: (handoverId: string) => void;
}

export function HandoverHistoryList({
  bundles,
  activeHandoverId,
  onSelectHandover,
  onDeleteHandover,
}: HandoverHistoryListProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (bundles.length === 0) {
    return (
      <div className="bg-[#161B22] border border-[#30363D] rounded-2xl p-6 text-center text-xs text-[#8B949E]">
        История передач смен пока пуста.
      </div>
    );
  }

  return (
    <section aria-label="История передач смен" className="space-y-2.5">
      {bundles.map((bundle) => {
        const { handover, checklist, tasks } = bundle;
        const isActive = handover.id === activeHandoverId;
        const doneCount = checklist.filter((c) => c.is_done).length;
        const tasksDone = tasks.filter((t) => t.is_completed).length;
        const participants = [
          handover.from_employee.trim() || 'Не указан',
          handover.to_employee.trim() || 'Сменщик',
        ].join(' → ');

        return (
          <div
            key={handover.id}
            className={`rounded-2xl border p-3.5 transition-colors ${
              isActive
                ? 'bg-[#161B22] border-[#2563EB]'
                : 'bg-[#161B22] border-[#30363D] hover:border-[#484F58]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <button
                type="button"
                onClick={() => onSelectHandover(handover.id)}
                className="flex-1 min-w-0 text-left space-y-1.5 cursor-pointer"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#F0F6FC] tabular-nums">
                    <CalendarDays className="w-4 h-4 text-[#60A5FA] shrink-0" />
                    <span>Смена {formatHandoverDateRu(handover.shift_date)}</span>
                  </span>
                  <span className="text-[#484F58]" aria-hidden="true">
                    ·
                  </span>
                  {handover.is_acknowledged ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#10B981]">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Принята</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
                      <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>Ожидает приёма</span>
                    </span>
                  )}
                </div>

                <div className="text-xs text-[#C9D1D9] truncate">{participants}</div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#8B949E]">
                  <span className="tabular-nums">
                    Чек-лист: {doneCount}/{checklist.length}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    Задачи: {tasksDone}/{tasks.length}
                  </span>
                  {handover.is_acknowledged && handover.acknowledged_by && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">
                        Принял(а): {handover.acknowledged_by}
                        {handover.acknowledged_at
                          ? ` (${formatHandoverDateTimeRu(handover.acknowledged_at)})`
                          : ''}
                      </span>
                    </>
                  )}
                </div>

                {(handover.cash_register_status.trim() || handover.general_notes.trim()) && (
                  <p className="text-[11px] text-[#6E7681] line-clamp-1 pt-0.5">
                    {handover.cash_register_status.trim() || handover.general_notes.trim()}
                  </p>
                )}
              </button>

              <div className="flex items-center gap-1 shrink-0">
                {bundles.length > 1 && (
                  <>
                    {confirmDeleteId === handover.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onDeleteHandover(handover.id);
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg bg-red-500/20 border border-red-500/50 text-red-300 text-[11px] font-semibold cursor-pointer"
                      >
                        Удалить?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(handover.id)}
                        aria-label="Удалить запись смены"
                        className="w-8 h-8 rounded-lg text-[#8B949E] hover:text-red-400 hover:bg-red-500/10 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </>
                )}

                <button
                  type="button"
                  onClick={() => onSelectHandover(handover.id)}
                  aria-label="Открыть смену"
                  className="w-8 h-8 rounded-lg text-[#8B949E] hover:text-[#F0F6FC] flex items-center justify-center cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}
