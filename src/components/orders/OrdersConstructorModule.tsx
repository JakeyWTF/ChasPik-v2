import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  PackagePlus,
  Store,
  Plus,
  Minus,
  Trash2,
  FileText,
  Copy,
  Check,
  Search,
  Sparkles,
  Layers,
  ChefHat,
  GlassWater,
  AlertCircle,
  RefreshCw,
  Edit3,
  X,
  Crown,
} from 'lucide-react';
import { triggerHaptic } from '../../lib/telegram';
import { formatDateRu } from '../../data/revisionDefaults';
import type { User, TtkCardItem } from '../../types';
import * as pdfMakeImport from 'pdfmake/build/pdfmake';
import * as pdfFontsImport from 'pdfmake/build/vfs_fonts';

export type OrderItemSection = 'bar' | 'kitchen';
export type OrderItemSource = 'ttk' | 'manual';
export type OrderUnitType = 'кг' | 'л' | 'шт' | 'мл' | 'г' | 'бут' | 'уп';

export interface OrderBuilderItem {
  id: string;
  name: string;
  section: OrderItemSection;
  qty: number;
  unit: OrderUnitType;
  source: OrderItemSource;
  ttkSources?: string[];
  comment?: string;
}

interface OrdersConstructorModuleProps {
  currentUser: User | null;
  pointCode?: string;
  hasPremiumAccess?: boolean;
  onBack: () => void;
}

const STORAGE_KEY_PREFIX = 'chaspik_order_builder_';
const TTK_STORAGE_KEY_PREFIX = 'chaspik_ttk_cards_';
const UNITS: OrderUnitType[] = ['кг', 'л', 'шт', 'мл', 'г', 'бут', 'уп'];

function getPdfMakeInstance() {
  const pdfMakeAny =
    (pdfMakeImport as unknown as { default?: any }).default ?? pdfMakeImport;
  const vfsAny =
    (pdfFontsImport as unknown as { default?: any }).default ?? pdfFontsImport;
  const resolvedVfs = vfsAny?.pdfMake?.vfs ?? vfsAny?.vfs ?? vfsAny;
  if (typeof pdfMakeAny.addVirtualFileSystem === 'function') {
    pdfMakeAny.addVirtualFileSystem(resolvedVfs);
  } else {
    pdfMakeAny.vfs = resolvedVfs;
  }
  pdfMakeAny.fonts = {
    Roboto: {
      normal: 'Roboto-Regular.ttf',
      bold: 'Roboto-Medium.ttf',
      italics: 'Roboto-Italic.ttf',
      bolditalics: 'Roboto-MediumItalic.ttf',
    },
  };
  return pdfMakeAny;
}

export const OrdersConstructorModule: React.FC<OrdersConstructorModuleProps> = ({
  currentUser,
  pointCode,
  hasPremiumAccess = true,
  onBack,
}) => {
  const resolvedPointCode = String(
    pointCode ||
      (currentUser as (User & { point_code?: string }) | null)?.point_code ||
      currentUser?.workplace_code ||
      currentUser?.raw_point_code ||
      'MAIN'
  )
    .trim()
    .toUpperCase();

  const pointLabel =
    currentUser?.workplace_name &&
    resolvedPointCode &&
    currentUser.workplace_name !== resolvedPointCode
      ? `${currentUser.workplace_name} (${resolvedPointCode})`
      : currentUser?.workplace_name || resolvedPointCode;

  const storageKey = `${STORAGE_KEY_PREFIX}${resolvedPointCode}`;

  const [activeTab, setActiveTab] = useState<OrderItemSection | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'nonzero' | 'ttk' | 'manual'>('all');
  const [items, setItems] = useState<OrderBuilderItem[]>([]);
  const [copied, setCopied] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // Manual item form state
  const [newName, setNewName] = useState('');
  const [newSection, setNewSection] = useState<OrderItemSection>('bar');
  const [newQty, setNewQty] = useState('1');
  const [newUnit, setNewUnit] = useState<OrderUnitType>('шт');
  const [newComment, setNewComment] = useState('');

  // Load items from localStorage per venue on mount or point switch
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setItems(parsed);
          return;
        }
      }
    } catch (e) {
      console.error('Failed to load order items:', e);
    }
    // If no saved items, auto-load from TTK
    loadItemsFromTtk(false);
  }, [storageKey]);

  // Save items to localStorage whenever they change
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(items));
    } catch (e) {
      console.error('Failed to save order items:', e);
    }
  }, [items, storageKey]);

  const loadTtkCardsForVenue = (): TtkCardItem[] => {
    try {
      const raw =
        localStorage.getItem(`${TTK_STORAGE_KEY_PREFIX}${resolvedPointCode}`) ||
        localStorage.getItem('chaspik_ttk_cards');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error('Failed to load TTK cards:', e);
    }
    return [];
  };

  const loadItemsFromTtk = (showToast = true) => {
    const ttkCards = loadTtkCardsForVenue();
    const ingredientMap = new Map<string, OrderBuilderItem>();

    // Preserve existing user manual items and quantities if reloading
    const existingManualItems = items.filter((i) => i.source === 'manual');
    const existingQtyMap = new Map<string, number>();
    items.forEach((i) => {
      if (i.qty > 0) {
        existingQtyMap.set(i.name.toLowerCase().trim(), i.qty);
      }
    });

    for (const card of ttkCards) {
      const section: OrderItemSection = card.category === 'drinks' ? 'bar' : 'kitchen';
      if (!Array.isArray(card.ingredients)) continue;

      for (const ing of card.ingredients) {
        const rawIngName = String(ing.name || '').trim();
        if (!rawIngName) continue;

        // Parse amount e.g. "500 г" -> qty=500, unit='г'
        let unit: OrderUnitType = 'шт';
        let parsedNum = 0;
        const amountStr = String(ing.amount || '').toLowerCase();
        if (amountStr.includes('мл')) unit = 'мл';
        else if (amountStr.includes('кг')) unit = 'кг';
        else if (amountStr.includes('л')) unit = 'л';
        else if (amountStr.includes('г')) unit = 'г';
        else if (amountStr.includes('бут')) unit = 'бут';
        else if (amountStr.includes('уп')) unit = 'уп';

        const matchNum = amountStr.match(/[\d.,]+/);
        if (matchNum) {
          parsedNum = parseFloat(matchNum[0].replace(',', '.')) || 0;
        }

        const key = `${rawIngName.toLowerCase()}__${section}__${unit}`;
        const existing = ingredientMap.get(key);
        const prevQty = existingQtyMap.get(rawIngName.toLowerCase().trim()) || 0;

        if (!existing) {
          ingredientMap.set(key, {
            id: `ttk_ing_${Math.random().toString(36).substring(2, 9)}`,
            name: rawIngName,
            section,
            qty: prevQty,
            unit,
            source: 'ttk',
            ttkSources: [card.title],
          });
        } else {
          if (!existing.ttkSources?.includes(card.title)) {
            existing.ttkSources = [...(existing.ttkSources || []), card.title];
          }
        }
      }
    }

    const ttkItems = Array.from(ingredientMap.values());
    const combined = [...ttkItems, ...existingManualItems];
    setItems(combined);
    if (showToast) {
      triggerHaptic('medium');
    }
  };

  const handleQtyChange = (id: string, delta: number) => {
    triggerHaptic('light');
    setItems((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const nextQty = Math.max(0, Math.round((item.qty + delta) * 100) / 100);
          return { ...item, qty: nextQty };
        }
        return item;
      })
    );
  };

  const handleQtyInput = (id: string, val: string) => {
    const num = parseFloat(val.replace(',', '.')) || 0;
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, qty: Math.max(0, num) } : item))
    );
  };

  const handleDeleteItem = (id: string) => {
    triggerHaptic('medium');
    setItems((prev) => prev.filter((i) => i.id !== id));
  };

  const handleAddManualItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    const qtyNum = parseFloat(newQty.replace(',', '.')) || 1;
    const newItem: OrderBuilderItem = {
      id: `manual_${Math.random().toString(36).substring(2, 9)}`,
      name: newName.trim(),
      section: newSection,
      qty: Math.max(0, qtyNum),
      unit: newUnit,
      source: 'manual',
      comment: newComment.trim() || undefined,
    };

    triggerHaptic('medium');
    setItems((prev) => [newItem, ...prev]);
    setNewName('');
    setNewComment('');
    setNewQty('1');
    setIsAddModalOpen(false);
  };

  const handleClearAll = () => {
    if (window.confirm('Очистить все количества и позиции в конструкторе заявок?')) {
      triggerHaptic('heavy');
      setItems((prev) => prev.map((i) => ({ ...i, qty: 0 })));
    }
  };

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (activeTab !== 'all' && item.section !== activeTab) return false;
      if (filterMode === 'nonzero' && item.qty <= 0) return false;
      if (filterMode === 'ttk' && item.source !== 'ttk') return false;
      if (filterMode === 'manual' && item.source !== 'manual') return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesSource = item.ttkSources?.some((s) => s.toLowerCase().includes(q));
        const matchesComment = item.comment?.toLowerCase().includes(q);
        if (!matchesName && !matchesSource && !matchesComment) return false;
      }
      return true;
    });
  }, [items, activeTab, filterMode, searchQuery]);

  const stats = useMemo(() => {
    const barTotal = items.filter((i) => i.section === 'bar');
    const barActive = barTotal.filter((i) => i.qty > 0);
    const kitchenTotal = items.filter((i) => i.section === 'kitchen');
    const kitchenActive = kitchenTotal.filter((i) => i.qty > 0);

    return {
      barCount: barTotal.length,
      barActiveCount: barActive.length,
      kitchenCount: kitchenTotal.length,
      kitchenActiveCount: kitchenActive.length,
      totalActive: barActive.length + kitchenActive.length,
    };
  }, [items]);

  const handleCopyText = () => {
    triggerHaptic('medium');
    const dateRu = formatDateRu(new Date().toISOString().slice(0, 10));
    let text = `📦 ЗАЯВКА ПО ТОЧКЕ: ${pointLabel}\n📅 Дата: ${dateRu}\n\n`;

    const barActive = items.filter((i) => i.section === 'bar' && i.qty > 0);
    const kitchenActive = items.filter((i) => i.section === 'kitchen' && i.qty > 0);

    if (barActive.length > 0) {
      text += `--- БАР (${barActive.length}) ---\n`;
      barActive.forEach((i, idx) => {
        text += `${idx + 1}. ${i.name} — ${i.qty} ${i.unit}${i.comment ? ` (${i.comment})` : ''}\n`;
      });
      text += '\n';
    }

    if (kitchenActive.length > 0) {
      text += `--- КУХНЯ (${kitchenActive.length}) ---\n`;
      kitchenActive.forEach((i, idx) => {
        text += `${idx + 1}. ${i.name} — ${i.qty} ${i.unit}${i.comment ? ` (${i.comment})` : ''}\n`;
      });
    }

    if (barActive.length === 0 && kitchenActive.length === 0) {
      text += 'В заявке пока не выбрано ни одной позиции с ненулевым количеством.';
    }

    navigator.clipboard.writeText(text.trim());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExportPdf = () => {
    setIsExportingPdf(true);
    triggerHaptic('medium');

    try {
      const pdfMake = getPdfMakeInstance();
      const dateRu = formatDateRu(new Date().toISOString().slice(0, 10));
      const activeItems = items.filter((i) => i.qty > 0);

      const barItems = activeItems.filter((i) => i.section === 'bar');
      const kitchenItems = activeItems.filter((i) => i.section === 'kitchen');

      const bodyRows: Array<Array<any>> = [
        [
          { text: '№', style: 'th', alignment: 'center' },
          { text: 'Наименование позиции', style: 'th' },
          { text: 'Раздел', style: 'th', alignment: 'center' },
          { text: 'Кол-во', style: 'th', alignment: 'right' },
          { text: 'Ед.', style: 'th', alignment: 'center' },
          { text: 'Источник / Примечание', style: 'th' },
        ],
      ];

      let rowIndex = 1;
      barItems.forEach((item) => {
        bodyRows.push([
          { text: String(rowIndex++), style: 'tdCenter' },
          { text: item.name, style: 'tdName' },
          { text: 'Бар', style: 'tdSectionBar', alignment: 'center' },
          { text: String(item.qty), style: 'tdQty', alignment: 'right' },
          { text: item.unit, style: 'tdCenter', alignment: 'center' },
          {
            text: item.source === 'ttk' ? `ТТК: ${item.ttkSources?.join(', ') || 'Рецептура'}` : item.comment || 'Вручную',
            style: 'tdNote',
          },
        ]);
      });

      kitchenItems.forEach((item) => {
        bodyRows.push([
          { text: String(rowIndex++), style: 'tdCenter' },
          { text: item.name, style: 'tdName' },
          { text: 'Кухня', style: 'tdSectionKitchen', alignment: 'center' },
          { text: String(item.qty), style: 'tdQty', alignment: 'right' },
          { text: item.unit, style: 'tdCenter', alignment: 'center' },
          {
            text: item.source === 'ttk' ? `ТТК: ${item.ttkSources?.join(', ') || 'Рецептура'}` : item.comment || 'Вручную',
            style: 'tdNote',
          },
        ]);
      });

      if (activeItems.length === 0) {
        bodyRows.push([
          { text: '1', style: 'tdCenter' },
          { text: 'Позиции не выбраны (укажите количество)', style: 'tdName' },
          { text: '—', style: 'tdCenter' },
          { text: '0', style: 'tdCenter' },
          { text: 'шт', style: 'tdCenter' },
          { text: 'Сформируйте заявку плюсиками', style: 'tdNote' },
        ]);
      }

      const docDefinition = {
        pageOrientation: 'portrait',
        pageMargins: [36, 36, 36, 36],
        content: [
          {
            columns: [
              { text: 'ЧАСПИК · КОНСТРУКТОР ЗАЯВОК', style: 'docSubHeader' },
              { text: dateRu, alignment: 'right', style: 'docSubHeader' },
            ],
            margin: [0, 0, 0, 8],
          },
          { text: `Заявка по точке: ${pointLabel}`, style: 'docTitle' },
          {
            canvas: [{ type: 'line', x1: 0, y1: 0, x2: 523, y2: 0, lineWidth: 2, lineColor: '#2563EB' }],
            margin: [0, 4, 0, 14],
          },
          {
            columns: [
              { text: `Всего позиций в заявке: ${activeItems.length}`, style: 'metaBox' },
              { text: `Бар: ${barItems.length} | Кухня: ${kitchenItems.length}`, style: 'metaBoxRight', alignment: 'right' },
            ],
            margin: [0, 0, 0, 12],
          },
          {
            table: {
              headerRows: 1,
              widths: [28, '*', 54, 52, 38, 140],
              body: bodyRows,
            },
            layout: {
              hLineWidth: () => 0.5,
              vLineWidth: () => 0.5,
              hLineColor: () => '#cbd5e1',
              vLineColor: () => '#cbd5e1',
              paddingLeft: () => 6,
              paddingRight: () => 6,
              paddingTop: () => 5,
              paddingBottom: () => 5,
            },
          },
          {
            text: `Документ сформирован автоматически в системе ЧасПик · ${dateRu}`,
            style: 'footerNote',
            alignment: 'center',
            margin: [0, 24, 0, 0],
          },
        ],
        styles: {
          docSubHeader: { fontSize: 10, bold: true, color: '#64748b' },
          docTitle: { fontSize: 18, bold: true, color: '#0f172a' },
          metaBox: { fontSize: 10, bold: true, color: '#334155' },
          metaBoxRight: { fontSize: 10, bold: true, color: '#334155' },
          th: { fontSize: 9, bold: true, fillColor: '#f1f5f9', color: '#1e293b' },
          tdCenter: { fontSize: 9, color: '#475569' },
          tdName: { fontSize: 9, bold: true, color: '#0f172a' },
          tdSectionBar: { fontSize: 9, bold: true, color: '#2563eb' },
          tdSectionKitchen: { fontSize: 9, bold: true, color: '#0d9488' },
          tdQty: { fontSize: 9, bold: true, color: '#0f172a' },
          tdNote: { fontSize: 8, color: '#64748b', italics: true },
          footerNote: { fontSize: 8, color: '#94a3b8' },
        },
        defaultStyle: { font: 'Roboto' },
      };

      const filename = `Заявка_${resolvedPointCode}_${new Date().toISOString().slice(0, 10)}.pdf`;
      pdfMake.createPdf(docDefinition).download(filename);
    } catch (e) {
      console.error('Failed to generate PDF:', e);
      alert('Не удалось сгенерировать PDF. Проверьте консоль.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  if (!hasPremiumAccess) {
    return (
      <div className="px-4 py-8 space-y-4">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-neutral-800 text-xs font-bold text-gray-800 dark:text-neutral-100 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Назад в Premium</span>
          </button>
        </div>
        <div className="p-6 rounded-3xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 space-y-3 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/20 text-amber-600 dark:text-amber-300 flex items-center justify-center">
            <Crown className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-gray-900 dark:text-white">
            Требуется доступ Premium для точки
          </h3>
          <p className="text-xs text-gray-600 dark:text-neutral-300 max-w-sm mx-auto">
            Модуль «Конструктор заявок» доступен для точек с активированным пакетом Premium. Текущая точка (<span className="font-mono font-semibold">{resolvedPointCode}</span>) не имеет активного Premium-доступа.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition cursor-pointer"
          >
            Вернуться назад
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="px-4 py-3 pb-44 space-y-4 max-w-4xl mx-auto">
      {/* Top Navigation & Venue Info */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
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
          <span className="text-[11px] font-semibold text-gray-600 dark:text-neutral-400 inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-neutral-100 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700">
            <Store className="w-3.5 h-3.5 text-teal-500 flex-shrink-0" />
            <span className="truncate">{pointLabel}</span>
          </span>
        )}
      </div>

      {/* Header Banner */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-[#161B22] border border-gray-200 dark:border-[#30363D] shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center flex-shrink-0">
            <PackagePlus className="w-6 h-6 text-violet-600 dark:text-violet-400" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-extrabold text-gray-900 dark:text-[#F0F6FC]">
                Конструктор заявок
              </h1>
              <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-blue-100/80 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-300/80 dark:border-blue-500/30">
                BETA
              </span>
            </div>
            <p className="text-xs text-gray-500 dark:text-[#8B949E]">
              Сбор позиций из ТТК бара и кухни · Автоматический расчет и выгрузка в PDF
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
          <button
            type="button"
            onClick={() => loadItemsFromTtk(true)}
            className="flex-1 sm:flex-none min-h-[40px] px-3.5 py-2 rounded-xl bg-gray-100 dark:bg-[#21262D] hover:bg-gray-200 dark:hover:bg-[#30363D] text-gray-800 dark:text-[#C9D1D9] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
            title="Обновить список из ТТК точек"
          >
            <RefreshCw className="w-3.5 h-3.5 text-teal-500" />
            <span>Обновить из ТТК</span>
          </button>

          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="flex-1 sm:flex-none min-h-[40px] px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-md shadow-violet-600/20 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Добавить позицию</span>
          </button>
        </div>
      </div>

      {/* Tabs & Filters */}
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-gray-200/75 dark:bg-[#161B22] border border-gray-300/60 dark:border-[#30363D]">
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`py-2 px-3 rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 ${
              activeTab === 'all'
                ? 'bg-white dark:bg-[#21262D] text-gray-900 dark:text-white shadow-sm'
                : 'text-gray-600 dark:text-[#8B949E] hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-violet-500" />
            <span>Всего ({items.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('bar')}
            className={`py-2 px-3 rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 ${
              activeTab === 'bar'
                ? 'bg-white dark:bg-[#21262D] text-gray-900 dark:text-white shadow-sm'
                : 'text-gray-600 dark:text-[#8B949E] hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            <GlassWater className="w-3.5 h-3.5 text-blue-500" />
            <span>Бар ({stats.barCount})</span>
            {stats.barActiveCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-extrabold flex items-center justify-center">
                {stats.barActiveCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('kitchen')}
            className={`py-2 px-3 rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 ${
              activeTab === 'kitchen'
                ? 'bg-white dark:bg-[#21262D] text-gray-900 dark:text-white shadow-sm'
                : 'text-gray-600 dark:text-[#8B949E] hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            <ChefHat className="w-3.5 h-3.5 text-teal-500" />
            <span>Кухня ({stats.kitchenCount})</span>
            {stats.kitchenActiveCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-teal-600 text-white text-[10px] font-extrabold flex items-center justify-center">
                {stats.kitchenActiveCount}
              </span>
            )}
          </button>
        </div>

        {/* Search & Subfilter */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск ингредиента или рецепта ТТК..."
              className="w-full min-h-[40px] pl-10 pr-4 rounded-xl bg-white dark:bg-[#161B22] border border-gray-200 dark:border-[#30363D] text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/50"
            />
          </div>

          <select
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value as any)}
            className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#161B22] border border-gray-200 dark:border-[#30363D] text-xs text-gray-700 dark:text-gray-300 font-medium cursor-pointer"
          >
            <option value="all">Все позиции</option>
            <option value="nonzero">С количеством &gt; 0</option>
            <option value="ttk">Только из ТТК</option>
            <option value="manual">Только ручные</option>
          </select>
        </div>
      </div>

      {/* Item Cards List */}
      <div className="space-y-2">
        {filteredItems.length === 0 ? (
          <div className="p-8 text-center rounded-3xl bg-white dark:bg-[#161B22] border border-gray-200 dark:border-[#30363D] space-y-3">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-gray-100 dark:bg-neutral-800 flex items-center justify-center text-gray-400">
              <PackagePlus className="w-6 h-6" />
            </div>
            <div className="text-sm font-bold text-gray-800 dark:text-white">
              Позиции не найдены
            </div>
            <p className="text-xs text-gray-500 dark:text-[#8B949E] max-w-xs mx-auto">
              По вашему запросу ничего не найдено или в базе ТТК пока нет ингредиентов для этой точки.
            </p>
            <div className="pt-2 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => loadItemsFromTtk(true)}
                className="px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold cursor-pointer"
              >
                Загрузить из ТТК
              </button>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-bold cursor-pointer"
              >
                Добавить вручную
              </button>
            </div>
          </div>
        ) : (
          filteredItems.map((item) => {
            const isBar = item.section === 'bar';
            const hasQty = item.qty > 0;

            return (
              <div
                key={item.id}
                className={`p-3.5 rounded-2xl border transition flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                  hasQty
                    ? 'bg-white dark:bg-[#161B22] border-violet-500/40 dark:border-violet-500/40 shadow-sm'
                    : 'bg-white/60 dark:bg-[#161B22]/60 border-gray-200 dark:border-[#30363D]'
                }`}
              >
                <div className="min-w-0 space-y-1 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md border ${
                        isBar
                          ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-500/30'
                          : 'bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-500/30'
                      }`}
                    >
                      {isBar ? 'Бар' : 'Кухня'}
                    </span>

                    <span className="text-sm font-bold text-gray-900 dark:text-[#F0F6FC] leading-snug">
                      {item.name}
                    </span>

                    {item.source === 'ttk' ? (
                      <span className="text-[10px] font-medium text-gray-500 dark:text-[#8B949E] bg-gray-100 dark:bg-[#21262D] px-2 py-0.5 rounded-md">
                        ТТК: {item.ttkSources?.join(', ') || 'Рецептура'}
                      </span>
                    ) : (
                      <span className="text-[10px] font-medium text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-500/15 px-2 py-0.5 rounded-md">
                        Вручную
                      </span>
                    )}
                  </div>

                  {item.comment && (
                    <p className="text-xs text-gray-500 dark:text-[#8B949E]">
                      Примечание: {item.comment}
                    </p>
                  )}
                </div>

                {/* Quantity Controls */}
                <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleQtyChange(item.id, -1)}
                      className="w-9 h-9 rounded-xl bg-gray-100 dark:bg-[#21262D] hover:bg-gray-200 dark:hover:bg-[#30363D] text-gray-700 dark:text-gray-200 flex items-center justify-center transition cursor-pointer"
                      title="Уменьшить"
                    >
                      <Minus className="w-4 h-4" />
                    </button>

                    <div className="relative">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={item.qty === 0 ? '' : item.qty}
                        onChange={(e) => handleQtyInput(item.id, e.target.value)}
                        placeholder="0"
                        className="w-16 h-9 text-center rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs font-bold text-gray-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-violet-500/50"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => handleQtyChange(item.id, 1)}
                      className="w-9 h-9 rounded-xl bg-gray-100 dark:bg-[#21262D] hover:bg-gray-200 dark:hover:bg-[#30363D] text-gray-700 dark:text-gray-200 flex items-center justify-center transition cursor-pointer"
                      title="Увеличить"
                    >
                      <Plus className="w-4 h-4" />
                    </button>

                    <span className="text-xs font-semibold text-gray-500 dark:text-[#8B949E] px-1 w-8">
                      {item.unit}
                    </span>
                  </div>

                  {item.source === 'manual' && (
                    <button
                      type="button"
                      onClick={() => handleDeleteItem(item.id)}
                      className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 flex items-center justify-center transition cursor-pointer"
                      title="Удалить позицию"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Summary Footer Bar */}
      <div className="fixed bottom-20 sm:bottom-4 left-4 right-4 z-30 max-w-4xl mx-auto p-4 rounded-3xl bg-white/95 dark:bg-[#161B22]/95 backdrop-blur-md border border-gray-200 dark:border-[#30363D] shadow-2xl flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="text-xs text-gray-700 dark:text-[#C9D1D9] font-medium text-center sm:text-left">
          Выбрано позиций с ненулевым количеством:{' '}
          <span className="font-extrabold text-violet-600 dark:text-violet-400 tabular-nums">
            {stats.totalActive}
          </span>{' '}
          из {items.length}
        </div>

        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto justify-center">
          <button
            type="button"
            onClick={handleClearAll}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-gray-100 dark:bg-[#21262D] hover:bg-gray-200 dark:hover:bg-[#30363D] text-gray-700 dark:text-[#C9D1D9] text-xs font-bold transition cursor-pointer"
          >
            Сбросить
          </button>

          <button
            type="button"
            onClick={handleCopyText}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
              copied
                ? 'bg-emerald-600 text-white'
                : 'bg-gray-900 dark:bg-[#30363D] hover:bg-gray-800 dark:hover:bg-[#484F58] text-white'
            }`}
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Скопировано' : 'Текст заявки'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExportingPdf}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-md shadow-violet-600/20 transition cursor-pointer disabled:opacity-50"
          >
            {isExportingPdf ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <FileText className="w-4 h-4" />
            )}
            <span>Выгрузить в PDF</span>
          </button>
        </div>
      </div>

      {/* Manual Item Add Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-white dark:bg-[#161B22] border border-gray-200 dark:border-[#30363D] rounded-3xl shadow-2xl overflow-hidden p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 dark:border-[#30363D] pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-400 flex items-center justify-center">
                  <Plus className="w-4 h-4" />
                </div>
                <h3 className="text-base font-bold text-gray-900 dark:text-[#F0F6FC]">
                  Добавить позицию вручную
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-gray-100 dark:bg-[#21262D] text-gray-500 hover:text-gray-900 dark:hover:text-white flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddManualItem} className="space-y-3.5">
              <div className="space-y-1">
                <label className="text-xs font-bold text-gray-700 dark:text-[#C9D1D9]">
                  Наименование позиции *
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Например: Салфетки бумажные"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/50"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-gray-700 dark:text-[#C9D1D9]">
                    Раздел
                  </label>
                  <select
                    value={newSection}
                    onChange={(e) => setNewSection(e.target.value as OrderItemSection)}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs text-gray-900 dark:text-white font-medium cursor-pointer"
                  >
                    <option value="bar">Бар</option>
                    <option value="kitchen">Кухня</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-gray-700 dark:text-[#C9D1D9]">
                    Ед. измерения
                  </label>
                  <select
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value as OrderUnitType)}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs text-gray-900 dark:text-white font-medium cursor-pointer"
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-gray-700 dark:text-[#C9D1D9]">
                    Количество
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={newQty}
                    onChange={(e) => setNewQty(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs font-bold text-gray-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-gray-700 dark:text-[#C9D1D9]">
                    Примечание
                  </label>
                  <input
                    type="text"
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    placeholder="Поставщик / Срочно"
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs text-gray-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="min-h-[40px] px-4 rounded-xl bg-gray-100 dark:bg-[#21262D] text-gray-700 dark:text-[#C9D1D9] text-xs font-bold cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-extrabold cursor-pointer shadow-md shadow-violet-600/20"
                >
                  Добавить
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
