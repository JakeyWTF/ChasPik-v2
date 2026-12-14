import { ArrowLeft, ClipboardList, Layers, PackagePlus, Sparkles, Store } from 'lucide-react';
import React from 'react';
import { triggerHaptic } from '../../lib/telegram';
import type { User } from '../../types';

interface OrdersConstructorStubViewProps {
  currentUser: User | null;
  pointCode?: string;
  onBack: () => void;
}

export const OrdersConstructorStubView: React.FC<OrdersConstructorStubViewProps> = ({
  currentUser,
  pointCode,
  onBack,
}) => {
  const resolvedPointCode = String(
    pointCode ||
      (currentUser as (User & { point_code?: string }) | null)?.point_code ||
      currentUser?.workplace_code ||
      currentUser?.raw_point_code ||
      ''
  )
    .trim()
    .toUpperCase();

  const pointLabel =
    currentUser?.workplace_name &&
    resolvedPointCode &&
    currentUser.workplace_name !== resolvedPointCode
      ? `${currentUser.workplace_name} (${resolvedPointCode})`
      : currentUser?.workplace_name || resolvedPointCode;

  return (
    <div className="px-4 py-3 pb-24 space-y-4">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onBack();
          }}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 text-xs font-bold text-gray-800 dark:text-neutral-100 transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Назад в Premium</span>
        </button>

        {pointLabel && (
          <span className="text-[11px] font-semibold text-gray-500 dark:text-neutral-400 truncate flex items-center gap-1">
            <Store className="w-3.5 h-3.5 text-teal-500 flex-shrink-0" />
            <span className="truncate">{pointLabel}</span>
          </span>
        )}
      </div>

      {/* Main Stub Card */}
      <section className="p-5 rounded-3xl bg-white dark:bg-[#161B22] border border-gray-200 dark:border-[#30363D] shadow-sm space-y-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center flex-shrink-0">
            <PackagePlus className="w-6 h-6 text-violet-500 dark:text-violet-400" />
          </div>

          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-extrabold text-gray-900 dark:text-[#F0F6FC] leading-tight">
                Конструктор заявок
              </h2>
              <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-100/90 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-300/80 dark:border-amber-500/30">
                Скоро
              </span>
            </div>

            {resolvedPointCode && (
              <p className="text-xs font-semibold text-gray-500 dark:text-[#8B949E]">
                Активная точка: <span className="font-mono text-gray-900 dark:text-[#F0F6FC]">{resolvedPointCode}</span>
              </p>
            )}
          </div>
        </div>

        <p className="text-xs sm:text-sm leading-relaxed text-gray-700 dark:text-[#C9D1D9]">
          Модуль готовится к запуску. Здесь появится удобный инструмент для быстрого сбора
          заявок по позициям, расходникам и нуждам смены прямо по вашей точке.
        </p>

        {/* Planned Capabilities Preview */}
        <div className="space-y-2 pt-1">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-gray-500 dark:text-[#8B949E]">
            Что планируется в модуле
          </div>

          <div className="p-3 rounded-2xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200/80 dark:border-[#30363D] flex items-start gap-2.5">
            <ClipboardList className="w-4 h-4 text-violet-500 dark:text-violet-400 flex-shrink-0 mt-0.5" />
            <div className="text-xs text-gray-700 dark:text-[#C9D1D9] leading-snug">
              Быстрый сбор заявок по позициям бара, кухни и хозяйственных нужд смены
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200/80 dark:border-[#30363D] flex items-start gap-2.5">
            <Layers className="w-4 h-4 text-teal-500 dark:text-teal-400 flex-shrink-0 mt-0.5" />
            <div className="text-xs text-gray-700 dark:text-[#C9D1D9] leading-snug">
              Готовые шаблоны заказов по поставщикам и зонам хранения точки
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200/80 dark:border-[#30363D] flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-amber-500 dark:text-amber-400 flex-shrink-0 mt-0.5" />
            <div className="text-xs text-gray-700 dark:text-[#C9D1D9] leading-snug">
              Отправка сформированной заявки в командный чат или передачу смены
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onBack();
          }}
          className="w-full min-h-[44px] py-2.5 px-4 rounded-2xl bg-gray-900 dark:bg-[#21262D] hover:bg-gray-800 dark:hover:bg-[#30363D] border border-gray-800 dark:border-[#30363D] text-white dark:text-[#F0F6FC] text-xs font-extrabold transition cursor-pointer"
        >
          Вернуться в Premium
        </button>
      </section>
    </div>
  );
};
