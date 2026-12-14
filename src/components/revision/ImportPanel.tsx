import { Camera, FileSpreadsheet } from 'lucide-react';

interface ImportPanelProps {
  onOpenFileImport: () => void;
  onOpenAiScan: () => void;
}

export function ImportPanel({ onOpenFileImport, onOpenAiScan }: ImportPanelProps) {
  return (
    <section
      aria-label="Импорт бланка ревизии"
      className="bg-[#161B22] border border-dashed border-[#30363D] rounded-2xl p-3.5"
    >
      <h2 className="text-center text-sm font-semibold text-[#F0F6FC] mb-2.5">
        Импорт бланка ревизии
      </h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onOpenFileImport}
          className="flex items-center justify-center gap-2 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.99] text-white text-xs font-semibold transition-all cursor-pointer"
        >
          <FileSpreadsheet className="w-4 h-4 shrink-0" />
          <span className="leading-tight">Excel / CSV / PDF / Текст</span>
        </button>
        <button
          type="button"
          onClick={onOpenAiScan}
          className="flex items-center justify-center gap-2 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#10B981] hover:bg-[#059669] active:scale-[0.99] text-[#052E1E] font-semibold text-xs transition-all cursor-pointer"
        >
          <Camera className="w-4 h-4 shrink-0" />
          <span className="leading-tight">Сканировать фото / скан (ИИ)</span>
        </button>
      </div>
      <p className="text-center text-[11px] text-[#8B949E] mt-2">
        Локальный разбор таблиц и PDF + резервное распознавание через ИИ
      </p>
    </section>
  );
}
