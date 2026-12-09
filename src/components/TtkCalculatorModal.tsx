import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Calculator, CheckCircle2, RotateCcw, X } from 'lucide-react';
import { triggerHaptic } from '../lib/telegram';
import { useLanguage } from '../contexts/LanguageContext';

export interface TtkCalculatorIngredient {
  name: string;
  amount: string;
}

interface TtkCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  cardTitle: string;
  yieldLabel: string;
  ingredients: TtkCalculatorIngredient[];
}

type CalcMode = 'byStock' | 'byYield';

interface ParsedAmount {
  value: number | null;
  unit: string;
}

function parseNumericToken(token: string): number | null {
  const cleaned = token.replace(/[\s\u00A0]/g, '');
  if (!cleaned) return null;

  // Handle English thousands separator like "1,000" or "1,250.5"
  const normalized = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)
    ? cleaned.replace(/,/g, '')
    : cleaned.replace(',', '.');

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

function parseAmountAndUnit(rawStr: string): ParsedAmount {
  const raw = String(rawStr || '').trim();
  if (!raw) return { value: null, unit: '' };

  const match = raw.match(/^([0-9][0-9\s\u00A0.,]*)\s*(.*)$/);
  if (!match) {
    return { value: null, unit: '' };
  }

  const value = parseNumericToken(match[1]);
  const unit = (match[2] || '').trim();
  return { value, unit };
}

function parseUserDecimalInput(raw: string): number {
  const cleaned = String(raw || '').replace(/[\s\u00A0]/g, '').replace(',', '.');
  if (!cleaned) return 0;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return 0;
  return num;
}

function toEditableInputString(num: number): string {
  const rounded = Math.round(num * 10) / 10;
  return String(rounded);
}

function formatScaledAmount(num: number, locale: string): string {
  const rounded = Math.round(num * 10) / 10;
  return rounded.toLocaleString(locale, { maximumFractionDigits: 1 });
}

function formatCoefficient(coeff: number, locale: string): string {
  const rounded = Math.round(coeff * 100) / 100;
  return rounded.toLocaleString(locale, { maximumFractionDigits: 2 });
}

export const TtkCalculatorModal: React.FC<TtkCalculatorModalProps> = ({
  isOpen,
  onClose,
  cardTitle,
  yieldLabel,
  ingredients,
}) => {
  const { locale, t } = useLanguage();

  const parsedIngredients = useMemo(() => {
    return ingredients.map((ing, index) => {
      const parsed = parseAmountAndUnit(ing.amount);
      return {
        index,
        name: ing.name,
        originalAmountText: ing.amount,
        baseValue: parsed.value,
        unit: parsed.unit,
      };
    });
  }, [ingredients]);

  const selectableIngredients = useMemo(
    () => parsedIngredients.filter((item) => item.baseValue !== null && item.baseValue > 0),
    [parsedIngredients]
  );

  const baseYieldInfo = useMemo(() => {
    const parsed = parseAmountAndUnit(yieldLabel);
    const unitLower = parsed.unit.toLowerCase();
    const isIngredientCountFallback =
      !parsed.unit || unitLower.startsWith('ингр') || unitLower.startsWith('ingr');

    if (parsed.value !== null && parsed.value > 0 && !isIngredientCountFallback) {
      return {
        value: parsed.value,
        unit: parsed.unit,
      };
    }

    return {
      value: 1,
      unit: t.myShift.ttk.calculator.batchUnit,
    };
  }, [yieldLabel, t.myShift.ttk.calculator.batchUnit]);

  const [mode, setMode] = useState<CalcMode>('byStock');
  const [selectedIngredientIdx, setSelectedIngredientIdx] = useState<number>(0);
  const [stockInput, setStockInput] = useState<string>('');
  const [yieldInput, setYieldInput] = useState<string>('');
  const [showSummary, setShowSummary] = useState<boolean>(false);

  // Initialize inputs cleanly whenever modal opens or target TTK changes
  useEffect(() => {
    if (!isOpen) {
      setShowSummary(false);
      return;
    }
    const firstValid = selectableIngredients[0];
    setMode(selectableIngredients.length > 0 ? 'byStock' : 'byYield');
    setSelectedIngredientIdx(firstValid ? firstValid.index : 0);
    setStockInput(
      firstValid && firstValid.baseValue !== null ? toEditableInputString(firstValid.baseValue) : ''
    );
    setYieldInput(toEditableInputString(baseYieldInfo.value));
    setShowSummary(false);
  }, [isOpen, cardTitle, yieldLabel, selectableIngredients, baseYieldInfo.value]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showSummary) {
          setShowSummary(false);
        } else {
          onClose();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, showSummary, onClose]);

  if (!isOpen) return null;

  const anchorIngredient =
    selectableIngredients.find((item) => item.index === selectedIngredientIdx) ||
    selectableIngredients[0] ||
    null;

  const currentCoefficient = (() => {
    if (mode === 'byStock') {
      if (!anchorIngredient || !anchorIngredient.baseValue || anchorIngredient.baseValue <= 0) {
        return 1;
      }
      const stockNum = parseUserDecimalInput(stockInput);
      return stockNum / anchorIngredient.baseValue;
    }
    const desiredYieldNum = parseUserDecimalInput(yieldInput);
    return baseYieldInfo.value > 0 ? desiredYieldNum / baseYieldInfo.value : 1;
  })();

  const recalculatedYieldValue = baseYieldInfo.value * currentCoefficient;
  const isModifiedScale = Math.abs(currentCoefficient - 1) > 0.001;

  const modeSummaryDetail =
    mode === 'byStock' && anchorIngredient
      ? `${t.myShift.ttk.calculator.modeByStock} · ${anchorIngredient.name} (${formatScaledAmount(
          parseUserDecimalInput(stockInput),
          locale
        )}${anchorIngredient.unit ? ` ${anchorIngredient.unit}` : ''})`
      : `${t.myShift.ttk.calculator.modeByYield} · ${formatScaledAmount(
          recalculatedYieldValue,
          locale
        )} ${baseYieldInfo.unit}`;

  const handleModeSwitch = (nextMode: CalcMode) => {
    if (nextMode === mode) return;
    triggerHaptic('light');
    if (nextMode === 'byYield') {
      setYieldInput(toEditableInputString(baseYieldInfo.value * currentCoefficient));
    } else if (anchorIngredient && anchorIngredient.baseValue !== null) {
      setStockInput(toEditableInputString(anchorIngredient.baseValue * currentCoefficient));
    }
    setMode(nextMode);
  };

  const handleAnchorChange = (nextIndex: number) => {
    triggerHaptic('light');
    setSelectedIngredientIdx(nextIndex);
    const chosen = selectableIngredients.find((item) => item.index === nextIndex);
    if (chosen && chosen.baseValue !== null) {
      setStockInput(toEditableInputString(chosen.baseValue));
    }
  };

  const handleReset = () => {
    triggerHaptic('light');
    if (anchorIngredient && anchorIngredient.baseValue !== null) {
      setStockInput(toEditableInputString(anchorIngredient.baseValue));
    }
    setYieldInput(toEditableInputString(baseYieldInfo.value));
  };

  const handleOpenSummary = () => {
    triggerHaptic('success');
    setShowSummary(true);
  };

  const handleExitAll = () => {
    triggerHaptic('light');
    setShowSummary(false);
    onClose();
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label={t.myShift.ttk.calculator.title}
      >
        <div
          className="w-full max-w-md max-h-[90vh] bg-white dark:bg-neutral-900 border-t sm:border border-gray-200 dark:border-neutral-800 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Mobile grab handle */}
          <div className="sm:hidden pt-2.5 pb-1 flex justify-center flex-shrink-0">
            <div className="w-10 h-1 rounded-full bg-gray-300 dark:bg-neutral-700" />
          </div>

          {/* Header */}
          <div className="px-4 pt-3 pb-3 border-b border-gray-100 dark:border-neutral-800 flex items-center justify-between gap-2 flex-shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center flex-shrink-0">
                <Calculator className="w-5 h-5 text-blue-500 dark:text-blue-400" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-extrabold text-gray-900 dark:text-white truncate">
                  {t.myShift.ttk.calculator.title}
                </h3>
                <p className="text-xs font-semibold text-gray-500 dark:text-neutral-400 truncate">
                  {cardTitle}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onClose();
              }}
              className="min-h-[40px] min-w-[40px] rounded-xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 text-gray-500 dark:text-neutral-300 flex items-center justify-center transition cursor-pointer flex-shrink-0"
              aria-label={t.common.close}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable Content */}
          <div className="p-4 space-y-3.5 overflow-y-auto flex-1">
            {/* 2-mode switcher */}
            <div className="p-1 rounded-2xl bg-gray-100 dark:bg-neutral-800/90 border border-gray-200/70 dark:border-neutral-800 grid grid-cols-2 gap-1">
              <button
                type="button"
                disabled={selectableIngredients.length === 0}
                onClick={() => handleModeSwitch('byStock')}
                className={`py-2 px-3 rounded-xl text-xs font-extrabold transition cursor-pointer disabled:opacity-50 ${
                  mode === 'byStock'
                    ? 'bg-[#1E88E5] text-white shadow-sm'
                    : 'text-gray-600 dark:text-neutral-300 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                {t.myShift.ttk.calculator.modeByStock}
              </button>
              <button
                type="button"
                onClick={() => handleModeSwitch('byYield')}
                className={`py-2 px-3 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                  mode === 'byYield'
                    ? 'bg-[#1E88E5] text-white shadow-sm'
                    : 'text-gray-600 dark:text-neutral-300 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                {t.myShift.ttk.calculator.modeByYield}
              </button>
            </div>

            {/* Calculation Inputs Card */}
            <div className="p-3.5 rounded-2xl bg-gray-50 dark:bg-neutral-800/60 border border-gray-200 dark:border-neutral-800 space-y-3">
              {mode === 'byStock' ? (
                selectableIngredients.length > 0 ? (
                  <>
                    <div>
                      <label className="block text-[11px] font-bold text-gray-600 dark:text-neutral-400 mb-1">
                        {t.myShift.ttk.calculator.ingredientSelectLabel}
                      </label>
                      <select
                        value={anchorIngredient ? anchorIngredient.index : 0}
                        onChange={(e) => handleAnchorChange(Number(e.target.value))}
                        className="w-full bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700 rounded-xl px-3 py-2.5 text-xs font-bold text-gray-900 dark:text-white focus:outline-none focus:border-blue-500 transition"
                      >
                        {selectableIngredients.map((item) => (
                          <option key={`${item.index}-${item.name}`} value={item.index}>
                            {item.name} — {t.myShift.ttk.calculator.normInlinePrefix}{' '}
                            {item.baseValue !== null
                              ? formatScaledAmount(item.baseValue, locale)
                              : item.originalAmountText}
                            {item.unit ? ` ${item.unit}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-600 dark:text-neutral-400 mb-1">
                        {t.myShift.ttk.calculator.actualStockLabel}
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          inputMode="decimal"
                          value={stockInput}
                          onChange={(e) => setStockInput(e.target.value)}
                          className="flex-1 min-w-0 bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700 rounded-xl px-3.5 py-2.5 text-sm font-mono font-extrabold text-gray-900 dark:text-white focus:outline-none focus:border-blue-500 transition tabular-nums"
                        />
                        {anchorIngredient?.unit && (
                          <span className="px-3 py-2.5 rounded-xl bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700 text-xs font-extrabold text-gray-700 dark:text-neutral-200 flex-shrink-0">
                            {anchorIngredient.unit}
                          </span>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-gray-500 dark:text-neutral-400">
                    {t.myShift.ttk.calculator.noCalculableIngredients}
                  </p>
                )
              ) : (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[11px] font-bold text-gray-600 dark:text-neutral-400">
                      {t.myShift.ttk.calculator.desiredYieldLabel}
                    </label>
                    <span className="text-[11px] font-semibold text-gray-500 dark:text-neutral-400 tabular-nums">
                      {t.myShift.ttk.calculator.baseYieldHintPrefix}{' '}
                      <strong className="font-mono text-gray-700 dark:text-neutral-200">
                        {formatScaledAmount(baseYieldInfo.value, locale)} {baseYieldInfo.unit}
                      </strong>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      inputMode="decimal"
                      value={yieldInput}
                      onChange={(e) => setYieldInput(e.target.value)}
                      className="flex-1 min-w-0 bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700 rounded-xl px-3.5 py-2.5 text-sm font-mono font-extrabold text-gray-900 dark:text-white focus:outline-none focus:border-blue-500 transition tabular-nums"
                    />
                    <span className="px-3 py-2.5 rounded-xl bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700 text-xs font-extrabold text-gray-700 dark:text-neutral-200 flex-shrink-0">
                      {baseYieldInfo.unit}
                    </span>
                  </div>
                </div>
              )}

              {/* Coefficient & Resulting Yield Summary */}
              <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
                <div
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-extrabold tabular-nums ${
                    isModifiedScale
                      ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-700/70 text-blue-700 dark:text-blue-300'
                      : 'bg-white dark:bg-neutral-900 border-gray-200 dark:border-neutral-700 text-gray-700 dark:text-neutral-300'
                  }`}
                >
                  <span>{t.myShift.ttk.calculator.coefficientLabel}</span>
                  <span className="font-mono">×{formatCoefficient(currentCoefficient, locale)}</span>
                </div>

                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50/90 dark:bg-teal-950/40 border border-teal-200/80 dark:border-teal-800/60 text-[11px] font-extrabold text-teal-700 dark:text-teal-300 tabular-nums">
                  <span>{t.myShift.ttk.calculator.resultYieldLabel}</span>
                  <span className="font-mono">
                    {formatScaledAmount(recalculatedYieldValue, locale)} {baseYieldInfo.unit}
                  </span>
                </div>
              </div>
            </div>

            {/* Scaled Ingredients List */}
            <div className="p-3.5 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 space-y-2">
              <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                {t.myShift.ttk.calculator.scaledIngredientsHeading}
              </h4>

              <div className="divide-y divide-gray-100 dark:divide-neutral-800">
                {parsedIngredients.map((ing) => {
                  const isAnchor =
                    mode === 'byStock' && anchorIngredient && anchorIngredient.index === ing.index;
                  const scaledVal =
                    ing.baseValue !== null ? ing.baseValue * currentCoefficient : null;

                  return (
                    <div
                      key={`calc-ing-${ing.index}-${ing.name}`}
                      className={`py-2.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3 ${
                        isAnchor ? 'bg-blue-500/5 -mx-2 px-2 rounded-xl' : ''
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-xs font-bold ${
                            isAnchor
                              ? 'text-blue-700 dark:text-blue-300'
                              : 'text-gray-800 dark:text-neutral-200'
                          }`}
                        >
                          {ing.name}
                        </span>
                        {isAnchor && (
                          <span className="text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-600 dark:text-blue-300 border border-blue-500/30">
                            {t.myShift.ttk.calculator.anchorBadge}
                          </span>
                        )}
                      </div>

                      <div className="text-right flex-shrink-0">
                        <div className="text-xs font-mono font-extrabold tabular-nums text-teal-600 dark:text-teal-300">
                          {scaledVal !== null
                            ? `${formatScaledAmount(scaledVal, locale)}${ing.unit ? ` ${ing.unit}` : ''}`
                            : ing.originalAmountText}
                        </div>
                        <div className="text-[10px] font-medium text-gray-400 dark:text-neutral-500 tabular-nums">
                          {t.myShift.ttk.calculator.wasPrefix} {ing.originalAmountText}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="px-4 pb-4 pt-3 border-t border-gray-100 dark:border-neutral-800 flex items-center gap-2.5 flex-shrink-0 bg-white dark:bg-neutral-900">
            <button
              type="button"
              onClick={handleReset}
              className="py-3 px-4 rounded-2xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 active:scale-[0.99] text-gray-700 dark:text-neutral-200 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t.myShift.ttk.calculator.resetBtn}</span>
            </button>

            <button
              type="button"
              onClick={handleOpenSummary}
              className="flex-1 py-3 px-4 rounded-2xl bg-[#1E88E5] hover:bg-blue-500 active:scale-[0.99] text-white font-extrabold text-xs sm:text-sm shadow-lg shadow-blue-600/20 transition cursor-pointer"
            >
              {t.myShift.ttk.calculator.doneBtn}
            </button>
          </div>
        </div>
      </div>

      {/* Final Recalculated Summary Overlay */}
      {showSummary && (
        <div
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => setShowSummary(false)}
          role="dialog"
          aria-modal="true"
          aria-label={`${t.myShift.ttk.calculator.summaryTitle}: ${cardTitle}`}
        >
          <div
            className="w-full max-w-md max-h-[88vh] bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Summary Header */}
            <div className="px-4 pt-4 pb-3.5 border-b border-gray-100 dark:border-neutral-800 flex items-center justify-between gap-2 flex-shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center flex-shrink-0">
                  <CheckCircle2 className="w-5 h-5 text-teal-500 dark:text-teal-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                    {t.myShift.ttk.calculator.summaryTitle}
                  </p>
                  <h3 className="text-base font-extrabold text-gray-900 dark:text-white truncate">
                    {cardTitle}
                  </h3>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setShowSummary(false);
                }}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 text-gray-500 dark:text-neutral-300 flex items-center justify-center transition cursor-pointer flex-shrink-0"
                aria-label={t.myShift.ttk.calculator.backToCalcBtn}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Summary Body */}
            <div className="p-4 space-y-3.5 overflow-y-auto flex-1">
              {/* Applied Factor, Final Yield & Mode Card */}
              <div className="p-3.5 rounded-2xl bg-gray-50 dark:bg-neutral-800/70 border border-gray-200 dark:border-neutral-800 space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded-xl bg-white dark:bg-neutral-900 border border-gray-200/80 dark:border-neutral-700/80">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500 dark:text-neutral-400">
                      {t.myShift.ttk.calculator.coefficientLabel}
                    </div>
                    <div className="text-base font-mono font-extrabold text-blue-600 dark:text-blue-400 tabular-nums mt-0.5">
                      ×{formatCoefficient(currentCoefficient, locale)}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl bg-white dark:bg-neutral-900 border border-gray-200/80 dark:border-neutral-700/80">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500 dark:text-neutral-400">
                      {t.myShift.ttk.calculator.resultYieldLabel}
                    </div>
                    <div className="text-base font-mono font-extrabold text-teal-600 dark:text-teal-300 tabular-nums mt-0.5 truncate">
                      {formatScaledAmount(recalculatedYieldValue, locale)} {baseYieldInfo.unit}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] font-semibold text-gray-600 dark:text-neutral-300 px-1 flex items-center gap-1.5 flex-wrap">
                  <span className="text-gray-400 dark:text-neutral-500 font-bold">
                    {t.myShift.ttk.calculator.summaryModeLabel}
                  </span>
                  <span>{modeSummaryDetail}</span>
                </div>
              </div>

              {/* Large Readable Ingredients List */}
              <div className="p-3.5 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 space-y-2">
                <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
                  {t.myShift.ttk.calculator.summaryIngredientsHeading}
                </h4>

                <div className="divide-y divide-gray-100 dark:divide-neutral-800">
                  {parsedIngredients.map((ing) => {
                    const isAnchor =
                      mode === 'byStock' &&
                      anchorIngredient &&
                      anchorIngredient.index === ing.index;
                    const scaledVal =
                      ing.baseValue !== null ? ing.baseValue * currentCoefficient : null;

                    return (
                      <div
                        key={`summary-ing-${ing.index}-${ing.name}`}
                        className={`py-3 first:pt-1.5 last:pb-1.5 flex items-center justify-between gap-3 ${
                          isAnchor ? 'bg-blue-500/5 -mx-2 px-2 rounded-xl' : ''
                        }`}
                      >
                        <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-bold text-gray-900 dark:text-white leading-snug">
                            {ing.name}
                          </span>
                          {isAnchor && (
                            <span className="text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-600 dark:text-blue-300 border border-blue-500/30">
                              {t.myShift.ttk.calculator.anchorBadge}
                            </span>
                          )}
                        </div>

                        <div className="text-right flex-shrink-0">
                          <span className="text-base font-mono font-extrabold tabular-nums text-teal-600 dark:text-teal-300 whitespace-nowrap">
                            {scaledVal !== null
                              ? `${formatScaledAmount(scaledVal, locale)}${ing.unit ? ` ${ing.unit}` : ''}`
                              : ing.originalAmountText}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Summary Footer */}
            <div className="px-4 pb-4 pt-3 border-t border-gray-100 dark:border-neutral-800 flex items-center gap-2.5 flex-shrink-0 bg-white dark:bg-neutral-900">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setShowSummary(false);
                }}
                className="py-3 px-3.5 rounded-2xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 active:scale-[0.99] text-gray-700 dark:text-neutral-200 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t.myShift.ttk.calculator.backToCalcBtn}</span>
              </button>

              <button
                type="button"
                onClick={handleExitAll}
                className="flex-1 py-3 px-4 rounded-2xl bg-[#1E88E5] hover:bg-blue-500 active:scale-[0.99] text-white font-extrabold text-xs sm:text-sm shadow-lg shadow-blue-600/20 transition cursor-pointer"
              >
                {t.myShift.ttk.calculator.exitBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
