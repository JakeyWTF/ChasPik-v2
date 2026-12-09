import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  FileUp,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Plus,
  Sparkles,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { triggerHaptic } from '../lib/telegram';
import { useLanguage } from '../contexts/LanguageContext';
import {
  checkAiServiceConfigured,
  clearGeminiApiKey,
  ImportedTtkCategory,
  ImportedTtkDraft,
  ImportedTtkSubcategory,
  ImportedTtkUnit,
  loadDecodedGeminiApiKey,
  maskGeminiApiKey,
  parseTtkFileSmart,
  parseTtkTextWithOpenRouterFallback,
  saveEncodedGeminiApiKey,
  TtkAiImportError,
} from '../lib/ttkImportAi';

export interface TtkImportedSavePayload {
  title: string;
  category: ImportedTtkCategory;
  subcategory: ImportedTtkSubcategory;
  yieldLabel: string;
  source: 'ai';
  ingredients: { name: string; amount: string }[];
  steps: string[];
}

interface TtkImportViewProps {
  pointLabel: string;
  onCancelToList: () => void;
  onSaveImportedCards: (cards: TtkImportedSavePayload[]) => Promise<void> | void;
  onOpenManualCreate?: () => void;
}

const UNITS: ImportedTtkUnit[] = ['г', 'мл', 'шт', 'л', 'кг', 'ст.л.', 'ч.л.', 'кап.'];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const TtkImportView: React.FC<TtkImportViewProps> = ({
  pointLabel,
  onCancelToList,
  onSaveImportedCards,
  onOpenManualCreate,
}) => {
  const { locale, t } = useLanguage();
  const aiT = t.myShift.ttk.aiImport;

  // Key state: prioritized from env/server, with optional backup in localStorage
  const [savedApiKey, setSavedApiKey] = useState<string>(() => loadDecodedGeminiApiKey());
  const [hasConfiguredService, setHasConfiguredService] = useState<boolean>(() =>
    Boolean(loadDecodedGeminiApiKey())
  );
  const [keyInput, setKeyInput] = useState<string>('');
  const [showKeyPanel, setShowKeyPanel] = useState<boolean>(false);
  const [showKeyPlain, setShowKeyPlain] = useState<boolean>(false);
  const [keySavedFeedback, setKeySavedFeedback] = useState<boolean>(false);
  const keyInputRef = useRef<HTMLInputElement | null>(null);

  // File & Analysis state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [isFallbackAiRunning, setIsFallbackAiRunning] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isNoKeyError, setIsNoKeyError] = useState<boolean>(false);
  const [zeroIngredientFallback, setZeroIngredientFallback] = useState<{
    drafts: ImportedTtkDraft[];
    fallbackText: string;
    fileName: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Preview drafts state
  const [previewDrafts, setPreviewDrafts] = useState<ImportedTtkDraft[]>([]);
  const [previewError, setPreviewError] = useState<string>('');
  const [isSavingToDb, setIsSavingToDb] = useState<boolean>(false);

  const categoryOptions: { id: ImportedTtkCategory; label: string }[] = [
    { id: 'prep', label: t.myShift.ttk.filterPrep },
    { id: 'drinks', label: t.myShift.ttk.filterDrinks },
    { id: 'dishes', label: t.myShift.ttk.filterDishes },
  ];

  useEffect(() => {
    let isMounted = true;
    checkAiServiceConfigured().then((status) => {
      if (isMounted) {
        setHasConfiguredService(status.configured);
      }
    });
    return () => {
      isMounted = false;
    };
  }, [savedApiKey]);

  const openKeyPanelWithFocus = () => {
    setShowKeyPanel(true);
    window.setTimeout(() => {
      keyInputRef.current?.focus();
    }, 60);
  };

  const handleSaveApiKey = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = keyInput.trim();
    if (!trimmed) {
      setErrorMessage(aiT.errorNoKey);
      setIsNoKeyError(true);
      triggerHaptic('error');
      return;
    }
    const saved = saveEncodedGeminiApiKey(trimmed);
    setSavedApiKey(saved);
    setHasConfiguredService(true);
    setKeyInput('');
    setShowKeyPanel(false);
    setShowKeyPlain(false);
    setErrorMessage('');
    setIsNoKeyError(false);
    setKeySavedFeedback(true);
    triggerHaptic('success');
    window.setTimeout(() => setKeySavedFeedback(false), 2500);
  };

  const handleDeleteApiKey = () => {
    triggerHaptic('warning');
    clearGeminiApiKey();
    setSavedApiKey(loadDecodedGeminiApiKey());
    setKeyInput('');
    setShowKeyPanel(false);
    setShowKeyPlain(false);
    checkAiServiceConfigured().then((st) => setHasConfiguredService(st.configured));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSelectedFile(file);
    setErrorMessage('');
    setIsNoKeyError(false);
    setZeroIngredientFallback(null);
    triggerHaptic('light');
  };

  const mapErrorToText = (err: unknown): string => {
    if (err instanceof TtkAiImportError) {
      switch (err.code) {
        case 'TIMEOUT':
          return err.detail ? `${aiT.errorTimeout} (${err.detail})` : aiT.errorTimeout;
        case 'NO_KEY':
          return aiT.errorNoKey;
        case 'UNSUPPORTED_FORMAT':
          return aiT.errorUnsupportedFormat;
        case 'FILE_TOO_LARGE':
          return aiT.errorFileTooLarge;
        case 'EMPTY_TABLE':
          return aiT.errorEmptyTable;
        case 'TABLE_PARSE_FAILED':
          return err.detail ? `${aiT.errorTableParse} (${err.detail})` : aiT.errorTableParse;
        case 'PDF_NO_TEXT':
          return err.detail || 'В PDF нет текстового слоя';
        case 'PDF_PARSE_FAILED':
          return err.detail ? `Не удалось прочитать PDF (${err.detail})` : 'Не удалось прочитать PDF';
        case 'INVALID_API_KEY':
          return err.detail ? `${aiT.errorInvalidApiKey} (${err.detail})` : aiT.errorInvalidApiKey;
        case 'QUOTA_EXCEEDED':
          if (err.detail && /free-models-per-day|лимит|Gemini/i.test(err.detail)) {
            return err.detail;
          }
          return err.detail ? `${aiT.errorQuotaExceeded} (${err.detail})` : aiT.errorQuotaExceeded;
        case 'NETWORK_ERROR':
          return err.detail ? `${aiT.errorNetwork} (${err.detail})` : aiT.errorNetwork;
        case 'EMPTY_RESULT':
          return err.detail ? `${aiT.errorEmptyResult} (${err.detail})` : aiT.errorEmptyResult;
        case 'BAD_RESPONSE':
          return err.detail ? `${aiT.errorBadResponse} (${err.detail})` : aiT.errorBadResponse;
        case 'API_ERROR':
          return err.detail || aiT.errorBadResponse;
        default:
          return err.detail || aiT.errorBadResponse;
      }
    }
    if (err instanceof Error && err.message) {
      return err.message;
    }
    return aiT.errorBadResponse;
  };

  const handleAnalyzeFile = async () => {
    if (isAnalyzing || isFallbackAiRunning) return;

    if (!selectedFile) {
      setErrorMessage(aiT.errorNoFile);
      setIsNoKeyError(false);
      triggerHaptic('error');
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      setIsAnalyzing(true);
      setErrorMessage('');
      setIsNoKeyError(false);
      setPreviewError('');
      setZeroIngredientFallback(null);
      triggerHaptic('light');

      const result = await parseTtkFileSmart(
        selectedFile,
        savedApiKey || undefined,
        controller.signal
      );

      if (result.status === 'success') {
        setPreviewDrafts(result.drafts);
        triggerHaptic('success');
      } else {
        setZeroIngredientFallback({
          drafts: result.drafts,
          fallbackText: result.fallbackText,
          fileName: result.fileName,
        });
        triggerHaptic('warning');
      }
    } catch (err) {
      console.warn('TTK import status:', err);
      if (err instanceof TtkAiImportError && err.code === 'NO_KEY') {
        setErrorMessage(aiT.errorNoKey);
        setIsNoKeyError(true);
        triggerHaptic('warning');
      } else if (err instanceof TtkAiImportError && err.code === 'INVALID_API_KEY') {
        openKeyPanelWithFocus();
        setErrorMessage(mapErrorToText(err));
        setIsNoKeyError(false);
        triggerHaptic('error');
      } else {
        setErrorMessage(mapErrorToText(err));
        setIsNoKeyError(false);
        triggerHaptic('error');
      }
    } finally {
      setIsAnalyzing(false);
      abortControllerRef.current = null;
    }
  };

  const handleRunOpenRouterFallback = async () => {
    if (!zeroIngredientFallback || isFallbackAiRunning || isAnalyzing) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      setIsFallbackAiRunning(true);
      setErrorMessage('');
      setIsNoKeyError(false);
      triggerHaptic('light');

      const drafts = await parseTtkTextWithOpenRouterFallback(
        zeroIngredientFallback.fallbackText,
        zeroIngredientFallback.fileName,
        savedApiKey || undefined,
        controller.signal
      );
      setZeroIngredientFallback(null);
      setPreviewDrafts(drafts);
      triggerHaptic('success');
    } catch (err) {
      console.warn('TTK fallback OpenRouter error:', err);
      if (err instanceof TtkAiImportError && err.code === 'INVALID_API_KEY') {
        openKeyPanelWithFocus();
      }
      setErrorMessage(mapErrorToText(err));
      triggerHaptic('error');
    } finally {
      setIsFallbackAiRunning(false);
      abortControllerRef.current = null;
    }
  };

  const handleOpenManualPreview = () => {
    triggerHaptic('light');
    const existingDrafts = zeroIngredientFallback?.drafts || [];
    const baseName = (zeroIngredientFallback?.fileName || selectedFile?.name || '')
      .replace(/\.[^/.]+$/, '')
      .trim();

    if (existingDrafts.length > 0) {
      setPreviewDrafts(existingDrafts);
    } else {
      const now = Date.now();
      setPreviewDrafts([
        {
          draftId: `manual-draft-${now}`,
          selected: true,
          title: baseName,
          category: 'prep',
          subcategory: '',
          outputAmount: '',
          outputUnit: 'г',
          ingredients: [
            {
              rowId: `manual-ing-${now}-0`,
              name: '',
              amount: '',
              unit: 'г',
            },
          ],
          instruction: '',
          source: 'ai',
        },
      ]);
    }
    setZeroIngredientFallback(null);
    setErrorMessage('');
  };

  const handleCancelAnalysis = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    setIsAnalyzing(false);
    setIsFallbackAiRunning(false);
    triggerHaptic('light');
  };

  // Preview editing helpers
  const updateDraft = (draftId: string, patch: Partial<ImportedTtkDraft>) => {
    setPreviewError('');
    setPreviewDrafts((prev) => prev.map((d) => (d.draftId === draftId ? { ...d, ...patch } : d)));
  };

  const updateDraftIngredient = (
    draftId: string,
    rowId: string,
    field: 'name' | 'amount' | 'unit',
    value: string
  ) => {
    setPreviewError('');
    setPreviewDrafts((prev) =>
      prev.map((d) => {
        if (d.draftId !== draftId) return d;
        return {
          ...d,
          ingredients: d.ingredients.map((row) =>
            row.rowId === rowId ? { ...row, [field]: value } : row
          ),
        };
      })
    );
  };

  const removeDraftIngredient = (draftId: string, rowId: string) => {
    triggerHaptic('light');
    setPreviewError('');
    setPreviewDrafts((prev) =>
      prev.map((d) => {
        if (d.draftId !== draftId) return d;
        return {
          ...d,
          ingredients: d.ingredients.filter((row) => row.rowId !== rowId),
        };
      })
    );
  };

  const addDraftIngredient = (draftId: string) => {
    triggerHaptic('light');
    setPreviewError('');
    setPreviewDrafts((prev) =>
      prev.map((d) => {
        if (d.draftId !== draftId) return d;
        return {
          ...d,
          ingredients: [
            ...d.ingredients,
            {
              rowId: `ai-ing-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: '',
              amount: '',
              unit: 'г',
            },
          ],
        };
      })
    );
  };

  const handleSaveSelected = async () => {
    const selected = previewDrafts.filter((d) => d.selected);
    if (selected.length === 0) {
      setPreviewError(aiT.errorSelectAtLeastOne);
      triggerHaptic('error');
      return;
    }

    const payloads: TtkImportedSavePayload[] = [];

    for (const draft of selected) {
      const cleanTitle = draft.title.trim();
      if (!cleanTitle) {
        setPreviewError(aiT.errorValidationSelected);
        triggerHaptic('error');
        return;
      }

      const validIngredients = draft.ingredients
        .map((row) => {
          const cleanName = row.name.trim();
          const num = Number(String(row.amount).replace(',', '.'));
          return {
            cleanName,
            num,
            unit: row.unit,
          };
        })
        .filter((r) => r.cleanName.length > 0 && Number.isFinite(r.num) && r.num > 0);

      if (validIngredients.length === 0) {
        setPreviewError(aiT.errorValidationSelected);
        triggerHaptic('error');
        return;
      }

      const outNum = Number(String(draft.outputAmount).replace(',', '.'));
      let yieldLabel = '';
      if (Number.isFinite(outNum) && outNum > 0) {
        const roundedOut = Math.round(outNum * 10) / 10;
        yieldLabel = `${roundedOut.toLocaleString(locale)} ${draft.outputUnit}`;
      } else {
        yieldLabel = `${validIngredients.length} ${t.myShift.ttk.form.ingrShortSuffix}`;
      }

      const steps = draft.instruction
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      payloads.push({
        title: cleanTitle,
        category: draft.category,
        subcategory: draft.category === 'drinks' ? draft.subcategory : '',
        yieldLabel,
        source: 'ai',
        ingredients: validIngredients.map((r) => ({
          name: r.cleanName,
          amount: `${Number(r.num.toFixed(2))} ${r.unit}`,
        })),
        steps,
      });
    }

    try {
      setIsSavingToDb(true);
      setPreviewError('');
      await onSaveImportedCards(payloads);
      triggerHaptic('success');
    } catch (saveErr: any) {
      console.error('Failed to save imported TTK cards:', saveErr);
      setPreviewError(saveErr?.message || 'Не удалось сохранить техкарты в базу данных. Попробуйте снова.');
      triggerHaptic('error');
    } finally {
      setIsSavingToDb(false);
    }
  };

  const renderFileIcon = (file: File) => {
    const lower = file.name.toLowerCase();
    if (
      lower.endsWith('.xlsx') ||
      lower.endsWith('.xls') ||
      lower.endsWith('.csv') ||
      lower.endsWith('.ods') ||
      lower.endsWith('.xlsm') ||
      lower.endsWith('.tsv')
    ) {
      return <FileSpreadsheet className="w-6 h-6 text-emerald-400" />;
    }
    if (lower.endsWith('.pdf') || lower.endsWith('.txt') || lower.endsWith('.text') || lower.endsWith('.md')) {
      return <FileText className="w-6 h-6 text-rose-400" />;
    }
    return <ImageIcon className="w-6 h-6 text-indigo-400" />;
  };

  const selectedCount = previewDrafts.filter((d) => d.selected).length;

  return (
    <div className="space-y-4">
      {/* Top Bar with subtle backup key button */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={isAnalyzing}
          onClick={() => {
            triggerHaptic('light');
            onCancelToList();
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 disabled:opacity-50 text-xs font-bold text-gray-800 dark:text-neutral-100 transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{t.myShift.ttk.form.cancelBtn}</span>
        </button>

        <div className="flex items-center gap-2">
          {pointLabel && (
            <span className="text-[11px] font-semibold text-gray-500 dark:text-neutral-400 truncate flex items-center gap-1 max-w-[150px] sm:max-w-none">
              <Store className="w-3.5 h-3.5 text-teal-500 flex-shrink-0" />
              <span className="truncate">{pointLabel}</span>
            </span>
          )}

          {previewDrafts.length === 0 && (
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={() => {
                triggerHaptic('light');
                if (showKeyPanel) {
                  setShowKeyPanel(false);
                } else {
                  openKeyPanelWithFocus();
                }
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition cursor-pointer flex-shrink-0 disabled:opacity-50 ${
                showKeyPanel
                  ? 'bg-indigo-600/15 border-indigo-500/40 text-indigo-400'
                  : 'bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 border-gray-200 dark:border-neutral-700 text-gray-600 dark:text-neutral-300'
              }`}
              title={aiT.apiKeyBackupTitle}
            >
              <KeyRound className="w-3.5 h-3.5 text-gray-500 dark:text-neutral-400" />
              <span>{aiT.apiKeyBtnLabel}</span>
              {hasConfiguredService && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Screen Heading */}
      <div>
        <h2 className="text-lg font-extrabold text-gray-900 dark:text-white font-sans flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-indigo-400 flex-shrink-0" />
          <span className="truncate">
            {previewDrafts.length > 0
              ? `${aiT.previewHeaderPrefix}: ${previewDrafts.length}`
              : aiT.screenTitle}
          </span>
        </h2>
        {previewDrafts.length > 0 && (
          <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5">
            {aiT.previewSubHint}
          </p>
        )}
      </div>

      {previewDrafts.length === 0 ? (
        <div className="space-y-4">
          {showKeyPanel && (
            <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-indigo-200 dark:border-indigo-500/30 shadow-sm space-y-3 animate-in fade-in slide-in-from-top-2 duration-150">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center flex-shrink-0">
                    <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xs font-extrabold text-gray-900 dark:text-white truncate">
                      {aiT.apiKeyBackupTitle}
                    </h3>
                    {savedApiKey && (
                      <p className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 truncate">
                        {aiT.apiKeySavedLabel} {maskGeminiApiKey(savedApiKey)}
                      </p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowKeyPanel(false)}
                  className="text-[11px] font-bold text-gray-500 dark:text-neutral-400 hover:text-gray-700 dark:hover:text-neutral-200 cursor-pointer"
                >
                  {aiT.apiKeyToggleBtn}
                </button>
              </div>

              <p className="text-[11px] text-gray-500 dark:text-neutral-400 leading-relaxed">
                {aiT.apiKeyBackupHint}
              </p>

              <form onSubmit={handleSaveApiKey} className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <input
                    ref={keyInputRef}
                    type={showKeyPlain ? 'text' : 'password'}
                    value={keyInput}
                    onChange={(e) => {
                      setErrorMessage('');
                      setIsNoKeyError(false);
                      setKeyInput(e.target.value);
                    }}
                    placeholder={aiT.apiKeyPlaceholder}
                    autoComplete="off"
                    className="w-full bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 rounded-xl pl-3 pr-9 py-2.5 text-xs font-mono text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-indigo-500 transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKeyPlain((v) => !v)}
                    aria-label={showKeyPlain ? aiT.hideKeyAria : aiT.showKeyAria}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-neutral-200 cursor-pointer"
                  >
                    {showKeyPlain ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={isAnalyzing}
                  className="px-3.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-[0.99] text-white text-xs font-extrabold transition cursor-pointer flex-shrink-0 disabled:opacity-50"
                >
                  {aiT.saveKeyBtn}
                </button>
              </form>

              {savedApiKey && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleDeleteApiKey}
                    className="text-[11px] font-bold text-rose-500 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    {aiT.deleteKeyBtn}
                  </button>
                </div>
              )}
            </div>
          )}

          {keySavedFeedback && (
            <div className="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs font-bold text-emerald-500 dark:text-emerald-400 flex items-center gap-1.5">
              <Check className="w-4 h-4" />
              <span>{aiT.keySavedToast}</span>
            </div>
          )}

          {/* File Upload Card */}
          <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 shadow-sm space-y-3.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.pdf,.xlsx,.xls,.csv,.ods,.xlsm,.tsv,.txt,.text,.md,image/jpeg,image/png,image/webp,application/pdf,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              onChange={handleFileChange}
              className="hidden"
            />

            {selectedFile ? (
              <div className="p-4 rounded-2xl bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700 flex items-center justify-center flex-shrink-0">
                    {renderFileIcon(selectedFile)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-gray-900 dark:text-white truncate">
                      {selectedFile.name}
                    </div>
                    <div className="text-[11px] font-mono text-gray-500 dark:text-neutral-400 mt-0.5">
                      {formatFileSize(selectedFile.size)}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-2 rounded-xl bg-gray-200 dark:bg-neutral-700 hover:bg-gray-300 dark:hover:bg-neutral-600 text-xs font-bold text-gray-800 dark:text-neutral-100 transition cursor-pointer flex-shrink-0 disabled:opacity-50"
                >
                  {aiT.changeFileBtn}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={() => {
                  triggerHaptic('light');
                  fileInputRef.current?.click();
                }}
                className="w-full py-8 px-4 rounded-2xl bg-gray-50 hover:bg-gray-100 dark:bg-neutral-800/60 dark:hover:bg-neutral-800 text-gray-900 dark:text-white font-bold flex flex-col items-center justify-center gap-3 border-2 border-dashed border-gray-300 dark:border-neutral-700 hover:border-indigo-400 dark:hover:border-indigo-500/60 transition cursor-pointer disabled:opacity-50"
              >
                <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center">
                  <FileUp className="w-6 h-6 text-indigo-400" />
                </div>
                <div className="space-y-1 text-center">
                  <div className="text-sm font-extrabold">{aiT.pickFileBtn}</div>
                  <div className="text-[11px] font-semibold text-gray-500 dark:text-neutral-400">
                    {aiT.fileFormatsHint}
                  </div>
                </div>
              </button>
            )}

            <p className="text-xs text-gray-500 dark:text-neutral-400 leading-relaxed text-center px-1">
              {aiT.screenSubtitle}
            </p>
          </div>

          {zeroIngredientFallback && (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-3">
              <div className="space-y-1">
                <p className="font-extrabold text-amber-300">
                  {locale === 'en-US'
                    ? 'No ingredients with quantities & units were detected automatically'
                    : 'Алгоритм не нашёл ингредиентов с количеством и единицей измерения'}
                </p>
                <p className="text-amber-200/80 leading-relaxed">
                  {locale === 'en-US'
                    ? 'You can try parsing this document via OpenRouter AI (up to 25s) or open the card in preview to edit ingredients manually.'
                    : 'Можно запустить разбор через OpenRouter (до 25 сек) или сразу открыть карточку в предпросмотре для ручного заполнения.'}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={isFallbackAiRunning || isAnalyzing}
                  onClick={handleRunOpenRouterFallback}
                  className="flex-1 py-2.5 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-70 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  {isFallbackAiRunning ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0" />
                      <span>
                        {locale === 'en-US'
                          ? 'Parsing via OpenRouter (up to 25s)...'
                          : 'Разбор через OpenRouter (до 25 сек)...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>
                        {locale === 'en-US'
                          ? 'Try OpenRouter AI (up to 25s)'
                          : 'Распознать через OpenRouter (до 25 сек)'}
                      </span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isFallbackAiRunning}
                  onClick={handleOpenManualPreview}
                  className="flex-1 py-2.5 px-3.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 disabled:opacity-50 text-neutral-100 font-bold text-xs border border-neutral-700 flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <span>
                    {locale === 'en-US'
                      ? 'Edit manually in preview'
                      : 'Редактировать в предпросмотре'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {errorMessage && (
            <div
              className={`p-3.5 rounded-2xl border text-xs font-semibold leading-relaxed space-y-2.5 ${
                isNoKeyError
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-300'
                  : 'bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300'
              }`}
            >
              <p>{errorMessage}</p>
              {isNoKeyError && (
                <div className="flex items-center gap-2 pt-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      openKeyPanelWithFocus();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-700 dark:text-amber-200 text-xs font-bold transition cursor-pointer"
                  >
                    {aiT.apiKeyManageBtn}
                  </button>
                  {onOpenManualCreate && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        onOpenManualCreate();
                      }}
                      className="px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 text-gray-800 dark:text-neutral-200 text-xs font-bold transition cursor-pointer"
                    >
                      {t.myShift.ttk.addManualBtn}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isAnalyzing || isFallbackAiRunning}
              onClick={handleAnalyzeFile}
              className="flex-1 py-3.5 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-500 active:scale-[0.99] disabled:opacity-70 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/25 transition cursor-pointer"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" />
                  <span>{aiT.analyzingStatus}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 flex-shrink-0" />
                  <span>{aiT.analyzeBtn}</span>
                </>
              )}
            </button>

            {(isAnalyzing || isFallbackAiRunning) && (
              <button
                type="button"
                onClick={handleCancelAnalysis}
                className="py-3.5 px-4 rounded-2xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 dark:text-rose-400 font-bold text-sm flex items-center justify-center gap-1.5 border border-rose-500/30 transition cursor-pointer flex-shrink-0"
                title={t.common.cancel}
              >
                <X className="w-4 h-4" />
                <span>{t.common.cancel}</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-xs font-bold text-indigo-300">
            <span>
              {aiT.selectedCountPrefix} {selectedCount} / {previewDrafts.length}
            </span>
          </div>

          <div className="space-y-4">
            {previewDrafts.map((draft, cardIdx) => (
              <div
                key={draft.draftId}
                className={`p-4 rounded-2xl border transition space-y-3.5 ${
                  draft.selected
                    ? 'bg-white dark:bg-neutral-900 border-gray-200 dark:border-neutral-800 shadow-sm'
                    : 'bg-gray-50/70 dark:bg-neutral-900/40 border-gray-200/60 dark:border-neutral-800/60 opacity-65'
                }`}
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-gray-100 dark:border-neutral-800">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={draft.selected}
                      onChange={(e) => {
                        triggerHaptic('light');
                        updateDraft(draft.draftId, { selected: e.target.checked });
                      }}
                      className="w-4 h-4 rounded accent-[#1E88E5] cursor-pointer"
                    />
                    <span className="text-xs font-extrabold text-gray-900 dark:text-white">
                      {aiT.includeCheckboxLabel} #{cardIdx + 1}
                    </span>
                  </label>

                  <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-indigo-100/90 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-300/80 dark:border-indigo-700/60 inline-flex items-center gap-1">
                    <Sparkles className="w-2.5 h-2.5" />
                    <span>{t.myShift.ttk.sourceAi}</span>
                  </span>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-neutral-400 mb-1">
                    {t.myShift.ttk.form.nameLabel}
                  </label>
                  <input
                    type="text"
                    value={draft.title}
                    placeholder={t.myShift.ttk.form.namePlaceholder}
                    onChange={(e) => updateDraft(draft.draftId, { title: e.target.value })}
                    className="w-full bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 rounded-xl px-3 py-2 text-sm font-bold text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 dark:text-neutral-400 mb-1">
                      {t.myShift.ttk.form.categoryLabel}
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {categoryOptions.map((cat) => {
                        const active = draft.category === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => {
                              triggerHaptic('light');
                              updateDraft(draft.draftId, { category: cat.id });
                            }}
                            className={`py-2 px-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                              active
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-gray-50 dark:bg-neutral-800 text-gray-600 dark:text-neutral-300 border-gray-200 dark:border-neutral-700'
                            }`}
                          >
                            {cat.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 dark:text-neutral-400 mb-1">
                      {aiT.outputLabel}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        inputMode="decimal"
                        value={draft.outputAmount}
                        placeholder="—"
                        onChange={(e) => updateDraft(draft.draftId, { outputAmount: e.target.value })}
                        className="flex-1 min-w-0 bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                      />
                      <select
                        value={draft.outputUnit}
                        onChange={(e) =>
                          updateDraft(draft.draftId, {
                            outputUnit: e.target.value as ImportedTtkUnit,
                          })
                        }
                        className="w-[62px] flex-shrink-0 bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 rounded-xl px-1.5 py-2 text-xs font-bold text-gray-900 dark:text-white focus:outline-none focus:border-blue-500"
                      >
                        {UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {draft.category === 'drinks' && (
                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 dark:text-neutral-400 mb-1">
                      {aiT.subfilterLabel}
                    </label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[
                        { id: '', label: aiT.subfilterAllDrinks },
                        { id: 'lemonades', label: aiT.subfilterLemonades },
                        { id: 'tea_coffee', label: aiT.subfilterTeaCoffee },
                        { id: 'cocktails', label: aiT.subfilterCocktails },
                      ].map((sub) => {
                        const active = (draft.subcategory || '') === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => {
                              triggerHaptic('light');
                              updateDraft(draft.draftId, { subcategory: sub.id as any });
                            }}
                            className={`py-1.5 px-1 rounded-xl text-[10px] font-bold border transition cursor-pointer truncate ${
                              active
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-gray-50 dark:bg-neutral-800 text-gray-600 dark:text-neutral-300 border-gray-200 dark:border-neutral-700'
                            }`}
                          >
                            {sub.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Ingredients */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold text-gray-600 dark:text-neutral-400">
                      {t.myShift.ttk.form.ingredientsLabel}
                    </label>
                    <button
                      type="button"
                      onClick={() => addDraftIngredient(draft.draftId)}
                      className="text-[11px] font-bold text-blue-500 hover:text-blue-400 inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>{t.myShift.ttk.form.addIngredientBtn.replace(/^\+\s*/, '')}</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {draft.ingredients.map((row) => (
                      <div key={row.rowId} className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={row.name}
                          onChange={(e) =>
                            updateDraftIngredient(draft.draftId, row.rowId, 'name', e.target.value)
                          }
                          placeholder={t.myShift.ttk.form.ingredientNamePlaceholder}
                          className="min-w-0 flex-1 bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 rounded-xl px-2.5 py-1.5 text-xs font-medium text-gray-900 dark:text-white focus:outline-none focus:border-blue-500"
                        />

                        <input
                          type="number"
                          step="any"
                          min="0"
                          inputMode="decimal"
                          value={row.amount}
                          onChange={(e) =>
                            updateDraftIngredient(draft.draftId, row.rowId, 'amount', e.target.value)
                          }
                          placeholder={t.myShift.ttk.form.amountPlaceholder}
                          className="w-[62px] flex-shrink-0 bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 rounded-xl px-1.5 py-1.5 text-xs font-mono font-bold text-gray-900 dark:text-white text-center focus:outline-none focus:border-blue-500"
                        />

                        <select
                          value={row.unit}
                          onChange={(e) =>
                            updateDraftIngredient(draft.draftId, row.rowId, 'unit', e.target.value)
                          }
                          className="w-[54px] flex-shrink-0 bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 rounded-xl px-1 py-1.5 text-xs font-bold text-gray-900 dark:text-white focus:outline-none focus:border-blue-500"
                        >
                          {UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>

                        {draft.ingredients.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeDraftIngredient(draft.draftId, row.rowId)}
                            title={t.myShift.ttk.form.removeIngredientTitle}
                            aria-label={t.myShift.ttk.form.removeIngredientTitle}
                            className="w-7 h-7 flex-shrink-0 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Instruction */}
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-neutral-400 mb-1">
                    {aiT.instructionLabel}
                  </label>
                  <textarea
                    rows={2}
                    value={draft.instruction}
                    onChange={(e) => updateDraft(draft.draftId, { instruction: e.target.value })}
                    placeholder={aiT.instructionPlaceholder}
                    className="w-full bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 rounded-xl p-2.5 text-xs font-medium text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500 resize-y leading-relaxed"
                  />
                </div>
              </div>
            ))}
          </div>

          {previewError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 text-xs font-semibold text-rose-700 dark:text-rose-300 text-center">
              {previewError}
            </div>
          )}

          {/* Save & Cancel Preview Actions */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={selectedCount === 0 || isSavingToDb}
              onClick={handleSaveSelected}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#1E88E5] hover:bg-blue-500 active:scale-[0.99] disabled:opacity-50 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-blue-600/25 transition cursor-pointer"
            >
              {isSavingToDb ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" />
                  <span>Сохранение в базу данных...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>{aiT.saveSelectedBtn}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setPreviewDrafts([]);
                setPreviewError('');
              }}
              className="w-full py-3 px-4 rounded-2xl bg-gray-100 hover:bg-gray-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 active:scale-[0.99] text-gray-800 dark:text-neutral-100 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 border border-gray-200 dark:border-neutral-700 transition cursor-pointer"
            >
              <span>{aiT.cancelPickAnotherBtn}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
