import { Check, Download, Loader2, Save } from 'lucide-react';

interface BottomActionBarProps {
  totalCount: number;
  enteredCount: number;
  justSaved: boolean;
  isSaving?: boolean;
  onOpenExport: () => void;
  onSaveRevision: () => void;
}

export function BottomActionBar({
  totalCount,
  enteredCount,
  justSaved,
  isSaving = false,
  onOpenExport,
  onSaveRevision,
}: BottomActionBarProps) {
  return (
    <div className="bg-[#161B22] border border-[#30363D] rounded-2xl p-3 space-y-2.5">
      <div className="flex items-center justify-center gap-2 text-xs text-[#8B949E]">
        <span>
          Итого: <strong className="text-[#F0F6FC] tabular-nums">{totalCount}</strong> позиций
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Введено:{' '}
          <strong className="text-[#10B981] tabular-nums">
            {enteredCount}/{totalCount}
          </strong>
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onOpenExport}
          className="flex items-center justify-center gap-1.5 min-h-[44px] px-2.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.99] text-white text-xs font-semibold transition-all cursor-pointer"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span className="truncate">Экспорт Excel / PDF</span>
        </button>
        <button
          type="button"
          onClick={onSaveRevision}
          disabled={isSaving}
          className={`flex items-center justify-center gap-1.5 min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
            justSaved
              ? 'bg-[#10B981]/15 border-[#10B981] text-[#10B981]'
              : 'bg-[#21262D] hover:bg-[#30363D] border-[#30363D] text-[#F0F6FC]'
          }`}
        >
          {isSaving ? (
            <>
              <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
              <span className="truncate">Сохранение...</span>
            </>
          ) : justSaved ? (
            <>
              <Check className="w-4 h-4 shrink-0" />
              <span>Сохранено</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4 shrink-0" />
              <span className="truncate">Сохранить ревизию</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
