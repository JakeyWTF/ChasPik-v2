import { Banknote, KeyRound } from 'lucide-react';
import { CASH_STATUS_PRESETS, KEYS_STATUS_PRESETS } from '../../data/handoverDefaults';

interface CashAndKeysCardProps {
  cashRegisterStatus: string;
  keysStatus: string;
  onChangeCashStatus: (value: string) => void;
  onChangeKeysStatus: (value: string) => void;
}

function applyStatusPreset(currentValue: string, preset: string, allPresets: readonly string[]): string {
  const trimmed = currentValue.trim();
  if (!trimmed) return preset;

  for (const existing of allPresets) {
    if (trimmed === existing) {
      return preset;
    }
    const separator = `${existing} · `;
    if (trimmed.startsWith(separator)) {
      const tail = trimmed.slice(separator.length).trim();
      return tail ? `${preset} · ${tail}` : preset;
    }
    const dashSeparator = `${existing} — `;
    if (trimmed.startsWith(dashSeparator)) {
      const tail = trimmed.slice(dashSeparator.length).trim();
      return tail ? `${preset} · ${tail}` : preset;
    }
  }

  return `${preset} · ${trimmed}`;
}

export function CashAndKeysCard({
  cashRegisterStatus,
  keysStatus,
  onChangeCashStatus,
  onChangeKeysStatus,
}: CashAndKeysCardProps) {
  return (
    <section
      aria-label="Контроль кассы и ключей"
      className="bg-[#161B22] border border-[#30363D] rounded-2xl p-3.5 space-y-4"
    >
      {/* Cash register block */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Banknote className="w-4 h-4 text-[#10B981] shrink-0" />
          <h2 className="text-sm font-semibold text-[#F0F6FC]">Контроль кассы</h2>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Быстрый статус кассы">
          {CASH_STATUS_PRESETS.map((preset) => {
            const isSelected = cashRegisterStatus.trim().startsWith(preset);
            return (
              <button
                key={preset}
                type="button"
                onClick={() =>
                  onChangeCashStatus(
                    applyStatusPreset(cashRegisterStatus, preset, CASH_STATUS_PRESETS)
                  )
                }
                className={`min-h-[36px] px-2.5 py-1 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                  isSelected
                    ? preset === 'Есть расхождение'
                      ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                      : 'bg-[#10B981]/15 border-[#10B981]/60 text-[#34D399]'
                    : 'bg-[#0D1117] border-[#30363D] text-[#C9D1D9] hover:border-[#484F58]'
                }`}
              >
                {preset}
              </button>
            );
          })}
        </div>

        <input
          type="text"
          value={cashRegisterStatus}
          onChange={(e) => onChangeCashStatus(e.target.value)}
          placeholder="Остаток в кассе, сверка терминала, комментарий по расхождениям..."
          aria-label="Статус и остаток кассы"
          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#0D1117] border border-[#30363D] focus:border-[#2563EB] text-xs sm:text-sm text-[#F0F6FC] placeholder-[#6E7681] outline-none transition-colors"
        />
      </div>

      <div className="border-t border-[#21262D]" />

      {/* Keys and access block */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#60A5FA] shrink-0" />
          <h2 className="text-sm font-semibold text-[#F0F6FC]">Ключи и доступы</h2>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Быстрый статус ключей">
          {KEYS_STATUS_PRESETS.map((preset) => {
            const isSelected = keysStatus.trim().startsWith(preset);
            return (
              <button
                key={preset}
                type="button"
                onClick={() =>
                  onChangeKeysStatus(applyStatusPreset(keysStatus, preset, KEYS_STATUS_PRESETS))
                }
                className={`min-h-[36px] px-2.5 py-1 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#2563EB]/15 border-[#2563EB]/70 text-[#93C5FD]'
                    : 'bg-[#0D1117] border-[#30363D] text-[#C9D1D9] hover:border-[#484F58]'
                }`}
              >
                {preset}
              </button>
            );
          })}
        </div>

        <input
          type="text"
          value={keysStatus}
          onChange={(e) => onChangeKeysStatus(e.target.value)}
          placeholder="Где находятся ключи, закрыты ли двери, сейф, бар и оборудование..."
          aria-label="Статус ключей и доступов"
          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#0D1117] border border-[#30363D] focus:border-[#2563EB] text-xs sm:text-sm text-[#F0F6FC] placeholder-[#6E7681] outline-none transition-colors"
        />
      </div>
    </section>
  );
}
