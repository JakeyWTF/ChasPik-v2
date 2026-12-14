import { ArrowLeft, CalendarDays, ChevronDown, ClipboardCheck, Store } from 'lucide-react';
import { formatDateRu } from '../../data/revisionDefaults';
import { Revision } from '../../types/inventory';

interface HeaderBarProps {
  revision: Revision;
  pointLabel?: string;
  onBack: () => void;
  onOpenRevisionManager: () => void;
}

export function HeaderBar({
  revision,
  pointLabel,
  onBack,
  onOpenRevisionManager,
}: HeaderBarProps) {
  return (
    <header className="bg-[#161B22] border border-[#30363D] rounded-2xl p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0D1117] border border-[#30363D] hover:border-[#484F58] text-xs font-semibold text-[#F0F6FC] transition-colors shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#60A5FA]" />
          <span>Назад в Premium</span>
        </button>

        {pointLabel && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#10B981]/12 border border-[#10B981]/30 text-[#34D399] text-[11px] font-semibold min-w-0">
            <Store className="w-3 h-3 shrink-0" />
            <span className="truncate">{pointLabel}</span>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#10B981]/12 border border-[#10B981]/30 flex items-center justify-center shrink-0">
            <ClipboardCheck className="w-5 h-5 text-[#10B981]" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-[#F0F6FC] tracking-tight leading-tight truncate">
              Конструктор ревизий
            </h1>
            <p className="text-xs text-[#8B949E] truncate mt-0.5">
              Импорт и учёт фактических остатков
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenRevisionManager}
          className="w-full inline-flex items-center justify-between gap-2 min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0D1117] hover:bg-[#1C2128] border border-[#30363D] hover:border-[#484F58] text-xs sm:text-sm font-medium text-[#F0F6FC] transition-colors cursor-pointer"
          aria-label="Переключить или создать ревизию"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <CalendarDays className="w-4 h-4 text-[#2563EB] shrink-0" />
            <span className="truncate tabular-nums">
              Ревизия от {formatDateRu(revision.revision_date)}
            </span>
          </span>
          <ChevronDown className="w-4 h-4 text-[#8B949E] shrink-0" />
        </button>
      </div>
    </header>
  );
}
