import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calculator,
  Camera,
  Check,
  ChevronRight,
  Crown,
  FileUp,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Store,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  User,
  TtkCardItem,
  TtkCategory,
  TtkSubcategory,
  TtkSource,
  TtkUnit,
  TtkIngredient,
} from '../types';
import { triggerHaptic } from '../lib/telegram';
import { useLanguage } from '../contexts/LanguageContext';
import { TtkCalculatorModal } from './TtkCalculatorModal';
import { TtkImportView, TtkImportedSavePayload } from './TtkImportView';
import {
  fetchTtkCardsFromSupabase,
  saveTtkCardToSupabase,
  saveTtkBatchToSupabase,
  deleteTtkCardInSupabase,
} from '../services/supabaseService';
import {
  getOrInitSectionLastSeen,
  isSameTtkAuthor,
  markSectionSeen,
  resolveUserPointCode,
} from '../services/unreadIndicatorsService';

export type TtkFilter = 'all' | TtkCategory;
export type { TtkCategory, TtkSubcategory, TtkSource, TtkUnit, TtkIngredient, TtkCardItem };

const TTK_UNITS: TtkUnit[] = ['г', 'мл', 'шт', 'л', 'кг'];
const STORAGE_KEY_PREFIX = 'chaspik_ttk_cards_';
const DELETED_STORAGE_KEY_PREFIX = 'chaspik_ttk_deleted_';

export type TtkDrinkSubFilter = 'all_drinks' | 'lemonades' | 'tea_coffee' | 'cocktails';

interface IngredientFormRow {
  rowId: string;
  name: string;
  amount: string;
  unit: TtkUnit;
}

interface TtkStubInfo {
  title: string;
  message: string;
  detail: string;
  icon: React.ComponentType<{ className?: string }>;
  iconBgClass: string;
  iconColorClass: string;
}

interface TtkBaseViewProps {
  currentUser: User | null;
  initialCardId?: string | null;
  onBack: () => void;
}

const DEMO_TTK_CARDS: TtkCardItem[] = [
  {
    id: 'ttk-strawberry-syrup',
    title: 'Клубничный сироп',
    titleEn: 'Strawberry Syrup',
    category: 'prep',
    yieldLabel: '1 000 мл',
    yieldLabelEn: '1,000 ml',
    source: 'ai',
    ingredients: [
      { name: 'Клубника пюре', amount: '500 г' },
      { name: 'Сахар', amount: '500 г' },
      { name: 'Вода', amount: '300 мл' },
    ],
    ingredientsEn: [
      { name: 'Strawberry puree', amount: '500 g' },
      { name: 'Sugar', amount: '500 g' },
      { name: 'Water', amount: '300 ml' },
    ],
    steps: [
      'Соедините воду и сахар в сотейнике, доведите до кипения при постоянном помешивании до полного растворения кристаллов.',
      'Снимите сироп с нагрева, добавьте клубничное пюре и аккуратно перемешайте венчиком до однородной текстуры.',
      'Охладите до комнатной температуры, процедите через мелкое сито и перелейте в маркированную бутылку (срок хранения 72 часа).',
    ],
    stepsEn: [
      'Combine water and sugar in a saucepan and bring to a simmer while stirring until sugar dissolves completely.',
      'Remove from heat, whisk in the strawberry puree until smooth.',
      'Cool to room temperature, fine-strain, and transfer to a labeled squeeze bottle (72h shelf life).',
    ],
  },
  {
    id: 'ttk-passionfruit-lemonade',
    title: 'Лимонад Маракуйя',
    titleEn: 'Passionfruit Lemonade',
    category: 'drinks',
    yieldLabel: '400 мл',
    yieldLabelEn: '400 ml',
    source: 'ai',
    ingredients: [
      { name: 'Пюре маракуйя', amount: '40 г' },
      { name: 'Сахарный сироп', amount: '20 мл' },
      { name: 'Лимонный фреш', amount: '20 мл' },
      { name: 'Газированная вода', amount: '180 мл' },
      { name: 'Лёд кубик', amount: '140 г' },
    ],
    ingredientsEn: [
      { name: 'Passionfruit puree', amount: '40 g' },
      { name: 'Simple syrup', amount: '20 ml' },
      { name: 'Fresh lemon juice', amount: '20 ml' },
      { name: 'Sparkling water', amount: '180 ml' },
      { name: 'Ice cubes', amount: '140 g' },
    ],
    steps: [
      'Наполните высокий бокал (хайбол) кубиковым льдом на 2/3 объёма.',
      'Влейте пюре маракуйя, сахарный сироп и лимонный фреш, аккуратно размешайте барной ложкой.',
      'Долейте охлаждённую газированную воду, украсьте долькой лимона и подавайте с трубочкой.',
    ],
    stepsEn: [
      'Fill a highball glass two-thirds full with cubed ice.',
      'Add passionfruit puree, simple syrup, and fresh lemon juice; stir gently with a bar spoon.',
      'Top with chilled sparkling water, garnish with a lemon wheel, and serve with a straw.',
    ],
  },
  {
    id: 'ttk-signature-burger',
    title: 'Фирменный бургер',
    titleEn: 'Signature Burger',
    category: 'dishes',
    yieldLabel: '350 г',
    yieldLabelEn: '350 g',
    source: 'manual',
    ingredients: [
      { name: 'Булочка бриошь', amount: '70 г' },
      { name: 'Котлета говяжья', amount: '150 г' },
      { name: 'Сыр чеддер', amount: '30 г' },
      { name: 'Фирменный соус', amount: '35 г' },
      { name: 'Томаты свежие', amount: '35 г' },
      { name: 'Салат и огурец марин.', amount: '30 г' },
    ],
    ingredientsEn: [
      { name: 'Brioche bun', amount: '70 g' },
      { name: 'Beef patty', amount: '150 g' },
      { name: 'Cheddar cheese', amount: '30 g' },
      { name: 'Signature sauce', amount: '35 g' },
      { name: 'Fresh tomato', amount: '35 g' },
      { name: 'Lettuce & pickles', amount: '30 g' },
    ],
    steps: [
      'Подрумяньте разрезанную булочку бриошь на сухом гриле 30–40 секунд.',
      'Обжарьте говяжью котлету до готовности, за 30 секунд до снятия выложите сверху ломтик чеддера для подплавления.',
      'Смажьте обе половинки булочки фирменным соусом, соберите бургер со свежими томатами, салатом, маринованным огурцом и котлетой.',
    ],
    stepsEn: [
      'Toast the sliced brioche bun on a dry flattop for 30–40 seconds.',
      'Sear the beef patty to temperature and melt the cheddar slice on top during the final 30 seconds.',
      'Spread signature sauce on both bun halves and layer with lettuce, pickles, tomato, and the patty.',
    ],
  },
  {
    id: 'ttk-caesar-sauce',
    title: 'Соус Цезарь',
    titleEn: 'Caesar Dressing',
    category: 'prep',
    yieldLabel: '500 г',
    yieldLabelEn: '500 g',
    source: 'manual',
    ingredients: [
      { name: 'Майонез базовый', amount: '320 г' },
      { name: 'Сыр Пармезан тёртый', amount: '70 г' },
      { name: 'Анчоусы филе', amount: '25 г' },
      { name: 'Горчица дижонская', amount: '35 г' },
      { name: 'Сок лимона', amount: '25 мл' },
      { name: 'Соус Ворчестер', amount: '15 мл' },
      { name: 'Чеснок очищенный', amount: '10 г' },
    ],
    ingredientsEn: [
      { name: 'Base mayonnaise', amount: '320 g' },
      { name: 'Grated Parmesan', amount: '70 g' },
      { name: 'Anchovy fillets', amount: '25 g' },
      { name: 'Dijon mustard', amount: '35 g' },
      { name: 'Lemon juice', amount: '25 ml' },
      { name: 'Worcestershire sauce', amount: '15 ml' },
      { name: 'Garlic cloves', amount: '10 g' },
    ],
    steps: [
      'Измельчите филе анчоусов, чеснок, горчицу, лимонный сок и соус Ворчестер погружным блендером до однородной эмульсии.',
      'Добавьте базовый майонез и тёртый Пармезан, пробейте ещё 15–20 секунд до кремовой консистенции.',
      'Переложите в гастроёмкость с крышкой, промаркируйте дату приготовления и уберите в холодильник при +2…+4 °C.',
    ],
    stepsEn: [
      'Blend anchovies, garlic, Dijon mustard, lemon juice, and Worcestershire sauce until smooth.',
      'Fold in base mayonnaise and grated Parmesan, pulsing 15–20 seconds until creamy.',
      'Transfer to a labeled container and chill at +2…+4 °C.',
    ],
  },
];

function createEmptyIngredientRow(): IngredientFormRow {
  return {
    rowId: `ing-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    amount: '',
    unit: 'г',
  };
}

function normalizeUnitToken(rawUnit?: string): TtkUnit {
  const lower = (rawUnit || '').trim().toLowerCase();
  if (lower === 'г' || lower === 'g') return 'г';
  if (lower === 'мл' || lower === 'ml') return 'мл';
  if (lower === 'шт' || lower === 'pcs') return 'шт';
  if (lower === 'л' || lower === 'l') return 'л';
  if (lower === 'кг' || lower === 'kg') return 'кг';
  return 'г';
}

function parseIngredientToRow(ing: TtkIngredient, index: number): IngredientFormRow {
  const raw = String(ing.amount || '').trim();
  const match = raw.match(/^\s*([0-9]+(?:[.,][0-9]+)?)\s*(г|мл|шт|л|кг|g|ml|pcs|l|kg)?\s*$/i);
  let amountVal = '';
  let unitVal: TtkUnit = 'г';

  if (match) {
    amountVal = match[1].replace(',', '.');
    unitVal = normalizeUnitToken(match[2]);
  } else {
    const numMatch = raw.match(/([0-9]+(?:[.,][0-9]+)?)/);
    if (numMatch) amountVal = numMatch[1].replace(',', '.');
    const unitMatch = raw.match(/(мл|кг|шт|г|л|ml|kg|pcs|g|l)/i);
    if (unitMatch) unitVal = normalizeUnitToken(unitMatch[1]);
  }

  return {
    rowId: `ing-edit-${index}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: ing.name || '',
    amount: amountVal,
    unit: unitVal,
  };
}

function loadCustomTtkCards(storageKey: string): TtkCardItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((c) => c && typeof c.id === 'string' && typeof c.title === 'string');
  } catch {
    return [];
  }
}

function saveCustomTtkCards(storageKey: string, cards: TtkCardItem[]): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(storageKey, JSON.stringify(cards));
}

function loadDeletedTtkIds(deletedStorageKey: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(deletedStorageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function saveDeletedTtkIds(deletedStorageKey: string, ids: string[]): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(deletedStorageKey, JSON.stringify(ids));
}

async function compressImageToDataUrl(file: File, maxWidth = 400, quality = 0.7): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('File read error'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Image decode error'));
      img.onload = () => {
        try {
          const ratio = img.width > maxWidth ? maxWidth / img.width : 1;
          const targetW = Math.max(1, Math.round(img.width * ratio));
          const targetH = Math.max(1, Math.round(img.height * ratio));

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable'));
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);

          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve(dataUrl);
        } catch (err) {
          reject(err);
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const TtkBaseView: React.FC<TtkBaseViewProps> = ({
  currentUser,
  initialCardId,
  onBack,
}) => {
  const { lang, locale, t } = useLanguage();

  const activePointId = String(currentUser?.workplace_id || currentUser?.workplace_code || 'default');
  const activePointStorageSlug = String(currentUser?.workplace_code || currentUser?.workplace_id || 'default')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_');
  const storageKey = `${STORAGE_KEY_PREFIX}${activePointStorageSlug}`;
  const deletedStorageKey = `${DELETED_STORAGE_KEY_PREFIX}${activePointStorageSlug}`;
  const unreadPointCode = resolveUserPointCode(currentUser) || activePointStorageSlug;
  const actorAuthorName = (currentUser?.name || currentUser?.username || '').trim();

  const [customCards, setCustomCards] = useState<TtkCardItem[]>(() => loadCustomTtkCards(storageKey));
  const [deletedDemoIds, setDeletedDemoIds] = useState<string[]>(() =>
    loadDeletedTtkIds(deletedStorageKey)
  );
  const entrySeenMsRef = useRef<number>(0);
  const [dismissedNewIds, setDismissedNewIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<TtkFilter>('all');
  const [selectedDrinkSubFilter, setSelectedDrinkSubFilter] = useState<TtkDrinkSubFilter>('all_drinks');
  const [selectedCard, setSelectedCard] = useState<TtkCardItem | null>(null);
  const [activeStub, setActiveStub] = useState<TtkStubInfo | null>(null);
  const [showCalculator, setShowCalculator] = useState(false);
  const [showImportView, setShowImportView] = useState(false);

  // Create / Edit Form State
  const [formMode, setFormMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [editingCard, setEditingCard] = useState<TtkCardItem | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState<TtkCategory>('prep');
  const [formSubcategory, setFormSubcategory] = useState<TtkSubcategory>('');
  const [formIngredients, setFormIngredients] = useState<IngredientFormRow[]>(() => [
    createEmptyIngredientRow(),
  ]);
  const [formTechnology, setFormTechnology] = useState('');
  const [formPhotoDataUrl, setFormPhotoDataUrl] = useState<string>('');
  const [isCompressingPhoto, setIsCompressingPhoto] = useState(false);
  const [formError, setFormError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Cloud Database Persistence & Sync State
  const [isLoadingCards, setIsLoadingCards] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [isSavingCard, setIsSavingCard] = useState(false);
  const [isDeletingCard, setIsDeletingCard] = useState(false);

  // Fetch cards from cloud database with local fallback & offline migration
  const loadCardsFromDb = async (showFeedback = false) => {
    try {
      if (showFeedback) setIsSyncing(true);
      else setIsLoadingCards(true);
      setSyncError(null);

      const result = await fetchTtkCardsFromSupabase(activePointId);
      const remoteCards = result.cards;
      const remoteDeletedDemoIds = result.deletedDemoIds;

      // Check if there are local-only cards that are not yet in Supabase
      const localCards = loadCustomTtkCards(storageKey);
      const remoteCardIds = new Set(remoteCards.map((c) => c.id));
      const unSavedLocalCards = localCards.filter((c) => !remoteCardIds.has(c.id));

      let finalCards = remoteCards;
      if (unSavedLocalCards.length > 0) {
        // Upload un-saved local cards to cloud database
        try {
          await saveTtkBatchToSupabase(activePointId, unSavedLocalCards);
          finalCards = [...unSavedLocalCards, ...remoteCards];
        } catch (uploadErr) {
          console.warn('Could not sync un-uploaded local cards to Supabase:', uploadErr);
          finalCards = [...unSavedLocalCards, ...remoteCards];
        }
      }

      // Merge deleted demo ids
      const localDeletedIds = loadDeletedTtkIds(deletedStorageKey);
      const mergedDeletedDemoIds = Array.from(new Set([...remoteDeletedDemoIds, ...localDeletedIds]));

      setCustomCards(finalCards);
      saveCustomTtkCards(storageKey, finalCards);

      setDeletedDemoIds(mergedDeletedDemoIds);
      saveDeletedTtkIds(deletedStorageKey, mergedDeletedDemoIds);

      if (showFeedback) {
        setSaveFeedback(
          lang === 'en'
            ? `Synced ${finalCards.length} cards with cloud`
            : `Синхронизировано: ${finalCards.length} ТТК в облаке`
        );
        setTimeout(() => setSaveFeedback(null), 3500);
      }
    } catch (err: any) {
      console.error('Failed to load TTK cards from database:', err);
      const errMsg = err?.message || (lang === 'en' ? 'Database connection error' : 'Ошибка подключения к базе данных');
      setSyncError(errMsg);
    } finally {
      setIsLoadingCards(false);
      setIsSyncing(false);
    }
  };

  // Reload stored point TTK cards when active point changes and trigger cloud fetch
  useEffect(() => {
    setCustomCards(loadCustomTtkCards(storageKey));
    setDeletedDemoIds(loadDeletedTtkIds(deletedStorageKey));
    setSelectedCard(null);
    setShowCalculator(false);
    setShowImportView(false);
    setFormMode('closed');
    setEditingCard(null);
    setShowDeleteConfirm(false);
    setDismissedNewIds(new Set());

    if (unreadPointCode) {
      const prevSeenIso = getOrInitSectionLastSeen(unreadPointCode, 'ttk');
      entrySeenMsRef.current = Date.parse(prevSeenIso) || 0;
      markSectionSeen(unreadPointCode, 'ttk');
    }

    loadCardsFromDb(false);
  }, [storageKey, deletedStorageKey, activePointId, unreadPointCode]);

  useEffect(() => {
    if (!activeStub && !showDeleteConfirm) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showDeleteConfirm) setShowDeleteConfirm(false);
        else if (activeStub) setActiveStub(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [activeStub, showDeleteConfirm]);

  const pointLabel =
    currentUser?.workplace_name && currentUser?.workplace_code && currentUser.workplace_name !== currentUser.workplace_code
      ? `${currentUser.workplace_name} (${currentUser.workplace_code})`
      : currentUser?.workplace_name || currentUser?.workplace_code || '';

  const getCategoryLabel = (cat: TtkCategory): string => {
    if (cat === 'prep') return t.myShift.ttk.filterPrep;
    if (cat === 'drinks') return t.myShift.ttk.filterDrinks;
    return t.myShift.ttk.filterDishes;
  };

  const getCategoryBadgeStyle = (cat: TtkCategory): string => {
    if (cat === 'prep') {
      return 'bg-teal-100/80 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border-teal-300/80 dark:border-teal-800/60';
    }
    if (cat === 'drinks') {
      return 'bg-cyan-100/80 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 border-cyan-300/80 dark:border-cyan-800/60';
    }
    return 'bg-amber-100/80 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-300/80 dark:border-amber-800/60';
  };

  const openImportView = () => {
    triggerHaptic('light');
    setSelectedCard(null);
    setShowCalculator(false);
    setFormMode('closed');
    setShowImportView(true);
  };

  const handleSaveImportedCards = async (importedPayloads: TtkImportedSavePayload[]): Promise<void> => {
    const nowIso = new Date().toISOString();
    const newCards: TtkCardItem[] = importedPayloads.map((payload, idx) => ({
      id: `ttk-ai-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      pointId: activePointId,
      title: payload.title,
      category: payload.category,
      subcategory: payload.subcategory,
      yieldLabel: payload.yieldLabel,
      source: 'ai',
      ingredients: payload.ingredients,
      steps: payload.steps,
      isCustom: true,
      createdAt: nowIso,
    }));

    // Save to persistent database first; if it throws, TtkImportView catches it and displays error
    await saveTtkBatchToSupabase(activePointId, newCards, currentUser?.id, actorAuthorName);

    const nextCustom = [...newCards, ...customCards];
    setCustomCards(nextCustom);
    try {
      saveCustomTtkCards(storageKey, nextCustom);
    } catch (storageErr) {
      console.warn('Could not persist imported TTK cards to localStorage:', storageErr);
    }

    if (unreadPointCode) markSectionSeen(unreadPointCode, 'ttk');
    setDismissedNewIds((prev) => new Set([...prev, ...newCards.map((c) => c.id)]));
    setShowImportView(false);
    setSelectedCard(null);
    setSelectedFilter('all');
    setSearchQuery('');
    setSaveFeedback(
      lang === 'en'
        ? `Saved ${newCards.length} cards to cloud database`
        : `Сохранено ${newCards.length} ТТК в облачную базу`
    );
    setTimeout(() => setSaveFeedback(null), 3500);
  };

  const openCreateForm = () => {
    triggerHaptic('light');
    setEditingCard(null);
    setFormTitle('');
    setFormCategory('prep');
    setFormSubcategory('');
    setFormIngredients([createEmptyIngredientRow()]);
    setFormTechnology('');
    setFormPhotoDataUrl('');
    setFormError('');
    setSelectedCard(null);
    setShowCalculator(false);
    setShowImportView(false);
    setFormMode('create');
  };

  const openEditForm = (card: TtkCardItem) => {
    triggerHaptic('light');
    const resolvedTitle = lang === 'en' ? card.titleEn || card.title : card.title;
    const resolvedIngredients =
      lang === 'en' ? card.ingredientsEn || card.ingredients : card.ingredients;
    const resolvedSteps = lang === 'en' ? card.stepsEn || card.steps : card.steps;

    const parsedRows =
      resolvedIngredients && resolvedIngredients.length > 0
        ? resolvedIngredients.map((ing, idx) => parseIngredientToRow(ing, idx))
        : [createEmptyIngredientRow()];

    setShowCalculator(false);
    setEditingCard(card);
    setFormTitle(resolvedTitle);
    setFormCategory(card.category);
    setFormSubcategory(card.subcategory || '');
    setFormIngredients(parsedRows);
    setFormTechnology((resolvedSteps || []).join('\n'));
    setFormPhotoDataUrl(card.photoDataUrl || '');
    setFormError('');
    setFormMode('edit');
  };

  const openCalculator = () => {
    triggerHaptic('light');
    setShowCalculator(true);
  };

  const handleAddIngredientRow = () => {
    triggerHaptic('light');
    setFormIngredients((prev) => [...prev, createEmptyIngredientRow()]);
  };

  const handleUpdateIngredientRow = (
    rowId: string,
    field: keyof Omit<IngredientFormRow, 'rowId'>,
    value: string
  ) => {
    setFormError('');
    setFormIngredients((prev) =>
      prev.map((row) => (row.rowId === rowId ? { ...row, [field]: value } : row))
    );
  };

  const handleRemoveIngredientRow = (rowId: string) => {
    triggerHaptic('light');
    setFormIngredients((prev) => (prev.length > 1 ? prev.filter((r) => r.rowId !== rowId) : prev));
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      setIsCompressingPhoto(true);
      setFormError('');
      const compressed = await compressImageToDataUrl(file, 400, 0.7);
      setFormPhotoDataUrl(compressed);
      triggerHaptic('success');
    } catch (err) {
      console.error('Photo compression error:', err);
      triggerHaptic('error');
      setFormError(t.myShift.ttk.form.errorPhotoRead);
    } finally {
      setIsCompressingPhoto(false);
    }
  };

  const computeYieldSummary = (validRows: { numericAmount: number; unit: TtkUnit }[]): string => {
    if (validRows.length === 0) return `0 ${t.myShift.ttk.form.ingrShortSuffix}`;
    const allMass = validRows.every((r) => r.unit === 'г' || r.unit === 'кг');
    if (allMass) {
      const totalGrams = validRows.reduce(
        (sum, r) => sum + (r.unit === 'кг' ? r.numericAmount * 1000 : r.numericAmount),
        0
      );
      const rounded = Math.round(totalGrams * 10) / 10;
      return `${rounded.toLocaleString(locale)} г`;
    }
    const allVol = validRows.every((r) => r.unit === 'мл' || r.unit === 'л');
    if (allVol) {
      const totalMl = validRows.reduce(
        (sum, r) => sum + (r.unit === 'л' ? r.numericAmount * 1000 : r.numericAmount),
        0
      );
      const rounded = Math.round(totalMl * 10) / 10;
      return `${rounded.toLocaleString(locale)} мл`;
    }
    return `${validRows.length} ${t.myShift.ttk.form.ingrShortSuffix}`;
  };

  const handleSaveNewTtk = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = formTitle.trim();
    if (!cleanTitle) {
      setFormError(t.myShift.ttk.form.errorNameRequired);
      triggerHaptic('error');
      return;
    }

    const parsedValidRows = formIngredients
      .map((row) => {
        const cleanName = row.name.trim();
        const parsedNum = Number(String(row.amount).replace(',', '.'));
        return {
          cleanName,
          numericAmount: parsedNum,
          rawAmount: String(row.amount).replace(',', '.').trim(),
          unit: row.unit,
        };
      })
      .filter((r) => r.cleanName.length > 0 && Number.isFinite(r.numericAmount) && r.numericAmount > 0);

    if (parsedValidRows.length === 0) {
      setFormError(t.myShift.ttk.form.errorIngredientsRequired);
      triggerHaptic('error');
      return;
    }

    const formattedIngredients: TtkIngredient[] = parsedValidRows.map((r) => ({
      name: r.cleanName,
      amount: `${Number(r.numericAmount.toFixed(2))} ${r.unit}`,
    }));

    const parsedSteps = formTechnology
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    const yieldSummary = computeYieldSummary(parsedValidRows);

    setIsSavingCard(true);
    setFormError('');

    try {
      if (formMode === 'edit' && editingCard) {
        const updatedCard: TtkCardItem = {
          id: editingCard.id,
          pointId: activePointId,
          title: cleanTitle,
          category: formCategory,
          subcategory: formCategory === 'drinks' ? formSubcategory : '',
          yieldLabel: yieldSummary,
          source: editingCard.source,
          photoDataUrl: formPhotoDataUrl || undefined,
          ingredients: formattedIngredients,
          steps: parsedSteps,
          isCustom: true,
          createdAt: editingCard.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        // Persist to Supabase first (requirement: verify persistence)
        await saveTtkCardToSupabase(activePointId, updatedCard, currentUser?.id, actorAuthorName);

        const existsInCustom = customCards.some((c) => c.id === updatedCard.id);
        const nextCustom = existsInCustom
          ? customCards.map((c) => (c.id === updatedCard.id ? updatedCard : c))
          : [updatedCard, ...customCards];

        setCustomCards(nextCustom);
        try {
          saveCustomTtkCards(storageKey, nextCustom);
        } catch (storageErr) {
          console.warn('Could not persist updated TTK card to localStorage:', storageErr);
        }

        if (unreadPointCode) markSectionSeen(unreadPointCode, 'ttk');
        setDismissedNewIds((prev) => new Set([...prev, updatedCard.id]));
        triggerHaptic('success');
        setSelectedCard(updatedCard);
        setEditingCard(null);
        setFormMode('closed');
        setSaveFeedback(
          lang === 'en'
            ? 'Card updated in cloud database'
            : 'ТТК обновлена в облачной базе'
        );
        setTimeout(() => setSaveFeedback(null), 3500);
        return;
      }

      const newCard: TtkCardItem = {
        id: `ttk-manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        pointId: activePointId,
        title: cleanTitle,
        category: formCategory,
        subcategory: formCategory === 'drinks' ? formSubcategory : '',
        yieldLabel: yieldSummary,
        source: 'manual',
        photoDataUrl: formPhotoDataUrl || undefined,
        ingredients: formattedIngredients,
        steps: parsedSteps,
        isCustom: true,
        createdAt: new Date().toISOString(),
      };

      // Persist to Supabase first
      await saveTtkCardToSupabase(activePointId, newCard, currentUser?.id, actorAuthorName);

      const nextCustom = [newCard, ...customCards];
      setCustomCards(nextCustom);
      try {
        saveCustomTtkCards(storageKey, nextCustom);
      } catch (storageErr) {
        console.warn('Could not persist TTK card to localStorage:', storageErr);
      }

      if (unreadPointCode) markSectionSeen(unreadPointCode, 'ttk');
      setDismissedNewIds((prev) => new Set([...prev, newCard.id]));
      triggerHaptic('success');
      setFormMode('closed');
      setSelectedFilter('all');
      setSearchQuery('');
      setSaveFeedback(
        lang === 'en'
          ? 'Card saved to cloud database'
          : 'ТТК сохранена в облачную базу'
      );
      setTimeout(() => setSaveFeedback(null), 3500);
    } catch (saveErr: any) {
      console.error('Failed to save TTK to database:', saveErr);
      triggerHaptic('error');
      setFormError(
        lang === 'en'
          ? `Database save error: ${saveErr?.message || 'Check connection'}`
          : `Ошибка сохранения в базу данных: ${saveErr?.message || 'Проверьте соединение'}`
      );
    } finally {
      setIsSavingCard(false);
    }
  };

  const handleConfirmDeleteTtk = async () => {
    if (!editingCard) return;
    const targetId = editingCard.id;
    const isDemo = DEMO_TTK_CARDS.some((demo) => demo.id === targetId);

    setIsDeletingCard(true);
    try {
      // Delete from Supabase
      await deleteTtkCardInSupabase(activePointId, targetId, isDemo);

      const nextCustom = customCards.filter((c) => c.id !== targetId);
      setCustomCards(nextCustom);
      try {
        saveCustomTtkCards(storageKey, nextCustom);
      } catch (storageErr) {
        console.warn('Could not update TTK cards in localStorage:', storageErr);
      }

      if (isDemo) {
        const nextDeleted = deletedDemoIds.includes(targetId)
          ? deletedDemoIds
          : [...deletedDemoIds, targetId];
        setDeletedDemoIds(nextDeleted);
        try {
          saveDeletedTtkIds(deletedStorageKey, nextDeleted);
        } catch (storageErr) {
          console.warn('Could not persist deleted TTK id in localStorage:', storageErr);
        }
      }

      triggerHaptic('warning');
      setShowDeleteConfirm(false);
      setFormMode('closed');
      setEditingCard(null);
      setSelectedCard(null);
      setSaveFeedback(
        lang === 'en' ? 'Card deleted from database' : 'ТТК удалена из базы данных'
      );
      setTimeout(() => setSaveFeedback(null), 3500);
    } catch (delErr: any) {
      console.error('Failed to delete TTK from database:', delErr);
      triggerHaptic('error');
      setFormError(
        lang === 'en'
          ? `Failed to delete from database: ${delErr?.message || 'Network error'}`
          : `Ошибка удаления из базы данных: ${delErr?.message || 'Ошибка сети'}`
      );
      setShowDeleteConfirm(false);
    } finally {
      setIsDeletingCard(false);
    }
  };

  const customCardIds = new Set(customCards.map((c) => c.id));
  const deletedIdSet = new Set(deletedDemoIds);
  const allCards: TtkCardItem[] = [
    ...customCards.filter((c) => !deletedIdSet.has(c.id)),
    ...DEMO_TTK_CARDS.filter((demo) => !customCardIds.has(demo.id) && !deletedIdSet.has(demo.id)),
  ];

  const handledInitialCardRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialCardId) {
      handledInitialCardRef.current = null;
      return;
    }
    if (handledInitialCardRef.current === initialCardId) return;
    const match = allCards.find((c) => c.id === initialCardId);
    if (match) {
      handledInitialCardRef.current = initialCardId;
      setFormMode('closed');
      setShowImportView(false);
      setShowCalculator(false);
      setSelectedCard(match);
      setDismissedNewIds((prev) => new Set([...prev, match.id]));
      if (unreadPointCode) markSectionSeen(unreadPointCode, 'ttk');
    }
  }, [initialCardId, allCards]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredCards = allCards.filter((card) => {
    if (selectedFilter !== 'all' && card.category !== selectedFilter) return false;
    if (selectedFilter === 'drinks' && selectedDrinkSubFilter !== 'all_drinks') {
      if ((card.subcategory || '') !== selectedDrinkSubFilter) return false;
    }
    if (!normalizedQuery) return true;
    const cardTitle = (lang === 'en' ? card.titleEn || card.title : card.title).toLowerCase();
    const fallbackTitle = card.title.toLowerCase();
    return cardTitle.includes(normalizedQuery) || fallbackTitle.includes(normalizedQuery);
  });

  const filterChips: { id: TtkFilter; label: string }[] = [
    { id: 'all', label: t.myShift.ttk.filterAll },
    { id: 'prep', label: t.myShift.ttk.filterPrep },
    { id: 'drinks', label: t.myShift.ttk.filterDrinks },
    { id: 'dishes', label: t.myShift.ttk.filterDishes },
  ];

  const categoryOptions: { id: TtkCategory; label: string }[] = [
    { id: 'prep', label: t.myShift.ttk.filterPrep },
    { id: 'drinks', label: t.myShift.ttk.filterDrinks },
    { id: 'dishes', label: t.myShift.ttk.filterDishes },
  ];

  return (
    <div className="px-4 py-3 pb-24 space-y-4">
      {showImportView ? (
        <TtkImportView
          pointLabel={pointLabel}
          onCancelToList={() => setShowImportView(false)}
          onSaveImportedCards={handleSaveImportedCards}
          onOpenManualCreate={openCreateForm}
        />
      ) : formMode !== 'closed' ? (
        /* ===================================================================== */
        /* CREATE / EDIT SCREEN: TTK CARD                                        */
        /* ===================================================================== */
        <form key={`ttk-form-${formMode}-${editingCard?.id || 'new'}`} onSubmit={handleSaveNewTtk} className="space-y-4">
          {/* Top bar */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setFormMode('closed');
                setEditingCard(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 text-xs font-bold text-gray-800 dark:text-neutral-100 transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t.myShift.ttk.form.cancelBtn}</span>
            </button>

            {pointLabel && (
              <span className="text-[11px] font-semibold text-gray-500 dark:text-neutral-400 truncate flex items-center gap-1">
                <Store className="w-3.5 h-3.5 text-teal-500 flex-shrink-0" />
                <span className="truncate">{pointLabel}</span>
              </span>
            )}
          </div>

          <div>
            <h2 className="text-lg font-extrabold text-gray-900 dark:text-white font-sans">
              {formMode === 'edit'
                ? t.myShift.ttk.form.editScreenTitle
                : t.myShift.ttk.form.screenTitle}
            </h2>
          </div>

          {/* Card Title & Category */}
          <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 shadow-sm space-y-3.5">
            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-neutral-300 mb-1.5">
                {t.myShift.ttk.form.nameLabel}
              </label>
              <input
                type="text"
                value={formTitle}
                onChange={(e) => {
                  setFormError('');
                  setFormTitle(e.target.value);
                }}
                placeholder={t.myShift.ttk.form.namePlaceholder}
                className="w-full bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500 transition"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-neutral-300 mb-1.5">
                {t.myShift.ttk.form.categoryLabel}
              </label>
              <div className="grid grid-cols-3 gap-2">
                {categoryOptions.map((cat) => {
                  const isActive = formCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setFormCategory(cat.id);
                      }}
                      className={`py-2 px-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        isActive
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : 'bg-gray-50 dark:bg-neutral-800 text-gray-600 dark:text-neutral-300 border-gray-200 dark:border-neutral-700 hover:bg-gray-100 dark:hover:bg-neutral-700/70'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {formCategory === 'drinks' && (
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-neutral-300 mb-1.5">
                  {t.myShift.ttk.subfilterLabel}
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { id: '', label: t.myShift.ttk.subfilterAllDrinks },
                    { id: 'lemonades', label: t.myShift.ttk.subfilterLemonades },
                    { id: 'tea_coffee', label: t.myShift.ttk.subfilterTeaCoffee },
                    { id: 'cocktails', label: t.myShift.ttk.subfilterCocktails },
                  ].map((sub) => {
                    const isActive = (formSubcategory || '') === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setFormSubcategory(sub.id as any);
                        }}
                        className={`py-2 px-1 rounded-xl text-xs font-bold border transition cursor-pointer truncate ${
                          isActive
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                            : 'bg-gray-50 dark:bg-neutral-800 text-gray-600 dark:text-neutral-300 border-gray-200 dark:border-neutral-700 hover:bg-gray-100 dark:hover:bg-neutral-700/70'
                        }`}
                      >
                        {sub.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Ingredients Block */}
          <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-gray-700 dark:text-neutral-300">
                {t.myShift.ttk.form.ingredientsLabel}
              </label>
              <span className="text-[11px] font-mono font-bold text-gray-400 dark:text-neutral-500">
                {formIngredients.length}
              </span>
            </div>

            <div className="space-y-2">
              {formIngredients.map((row) => (
                <div
                  key={row.rowId}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={row.name}
                    onChange={(e) => handleUpdateIngredientRow(row.rowId, 'name', e.target.value)}
                    placeholder={t.myShift.ttk.form.ingredientNamePlaceholder}
                    className="min-w-0 flex-1 bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 rounded-xl px-3 py-2 text-xs font-medium text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                  />

                  <input
                    type="number"
                    step="any"
                    min="0"
                    inputMode="decimal"
                    value={row.amount}
                    onChange={(e) => handleUpdateIngredientRow(row.rowId, 'amount', e.target.value)}
                    placeholder={t.myShift.ttk.form.amountPlaceholder}
                    className="w-[68px] flex-shrink-0 bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 rounded-xl px-2 py-2 text-xs font-mono font-bold text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500 text-center"
                  />

                  <select
                    value={row.unit}
                    onChange={(e) =>
                      handleUpdateIngredientRow(row.rowId, 'unit', e.target.value as TtkUnit)
                    }
                    className="w-[56px] flex-shrink-0 bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 rounded-xl px-1.5 py-2 text-xs font-bold text-gray-900 dark:text-white focus:outline-none focus:border-blue-500"
                  >
                    {TTK_UNITS.map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))}
                  </select>

                  {formIngredients.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveIngredientRow(row.rowId)}
                      title={t.myShift.ttk.form.removeIngredientTitle}
                      aria-label={t.myShift.ttk.form.removeIngredientTitle}
                      className="w-8 h-8 flex-shrink-0 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={handleAddIngredientRow}
              className="w-full py-2.5 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-neutral-800 dark:hover:bg-neutral-700/80 text-blue-600 dark:text-blue-400 font-bold text-xs flex items-center justify-center gap-1.5 border border-dashed border-gray-300 dark:border-neutral-700 transition cursor-pointer"
            >
              <span>{t.myShift.ttk.form.addIngredientBtn}</span>
            </button>
          </div>

          {/* Preparation Technology / Notes */}
          <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 shadow-sm space-y-2">
            <label className="block text-xs font-bold text-gray-700 dark:text-neutral-300">
              {t.myShift.ttk.form.technologyLabel}
            </label>
            <textarea
              rows={4}
              value={formTechnology}
              onChange={(e) => setFormTechnology(e.target.value)}
              placeholder={t.myShift.ttk.form.technologyPlaceholder}
              className="w-full bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 rounded-xl p-3 text-xs font-medium text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500 resize-y leading-relaxed"
            />
          </div>

          {/* Optional Image Upload with Canvas Compression */}
          <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-gray-700 dark:text-neutral-300">
                {t.myShift.ttk.form.photoSectionLabel}
              </label>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/*"
              onChange={handlePhotoFileChange}
              className="hidden"
            />

            {formPhotoDataUrl ? (
              <div className="flex items-center gap-3 p-2.5 rounded-xl bg-gray-50 dark:bg-neutral-800/70 border border-gray-200 dark:border-neutral-700">
                <img
                  src={formPhotoDataUrl}
                  alt={formTitle || t.myShift.ttk.form.screenTitle}
                  className="w-16 h-16 rounded-xl object-cover flex-shrink-0 border border-gray-200 dark:border-neutral-700"
                />
                <div className="flex-1 min-w-0 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isCompressingPhoto}
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-xl bg-gray-200 dark:bg-neutral-700 hover:bg-gray-300 dark:hover:bg-neutral-600 text-xs font-bold text-gray-800 dark:text-neutral-100 inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{t.myShift.ttk.form.changePhotoBtn}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setFormPhotoDataUrl('');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-xs font-bold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.myShift.ttk.form.removePhotoBtn}</span>
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={isCompressingPhoto}
                onClick={() => {
                  triggerHaptic('light');
                  fileInputRef.current?.click();
                }}
                className="w-full py-3 px-3 rounded-xl bg-gray-50 hover:bg-gray-100 dark:bg-neutral-800/80 dark:hover:bg-neutral-800 text-gray-700 dark:text-neutral-200 font-bold text-xs flex items-center justify-center gap-2 border border-dashed border-gray-300 dark:border-neutral-700 transition cursor-pointer disabled:opacity-60"
              >
                <ImagePlus className="w-4 h-4 text-blue-500" />
                <span>{t.myShift.ttk.form.uploadPhotoBtn}</span>
              </button>
            )}

            <p className="text-[11px] text-gray-400 dark:text-neutral-500">
              {t.myShift.ttk.form.photoHint}
            </p>
          </div>

          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 text-xs font-semibold text-rose-700 dark:text-rose-300 text-center">
              {formError}
            </div>
          )}

          {/* Save TTK Submit Button */}
          <button
            type="submit"
            disabled={isCompressingPhoto || isSavingCard}
            className="w-full py-3.5 px-4 rounded-2xl bg-[#1E88E5] hover:bg-blue-500 active:scale-[0.99] disabled:opacity-60 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-blue-600/25 transition cursor-pointer"
          >
            {isSavingCard ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>
              {isSavingCard
                ? (lang === 'en' ? 'Saving to cloud...' : 'Сохранение в облако...')
                : formMode === 'edit'
                ? t.myShift.ttk.form.saveEditBtn
                : t.myShift.ttk.form.saveBtn}
            </span>
          </button>

          {/* Delete Card Button (strictly in edit mode) */}
          {formMode === 'edit' && editingCard && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setShowDeleteConfirm(true);
              }}
              className="w-full py-3 px-4 rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/50 active:scale-[0.99] border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>{t.myShift.ttk.form.deleteCardBtn}</span>
            </button>
          )}
        </form>
      ) : selectedCard ? (
        /* ===================================================================== */
        /* DETAIL SCREEN: TTK CARD                                               */
        /* ===================================================================== */
        <div key={`ttk-detail-${selectedCard.id}`} className="space-y-4">
          {/* Top bar: Back to list */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setSelectedCard(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 text-xs font-bold text-gray-800 dark:text-neutral-100 transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t.myShift.ttk.backToList}</span>
            </button>

            {pointLabel && (
              <span className="text-[11px] font-semibold text-gray-500 dark:text-neutral-400 truncate flex items-center gap-1">
                <Store className="w-3.5 h-3.5 text-teal-500 flex-shrink-0" />
                <span className="truncate">{pointLabel}</span>
              </span>
            )}
          </div>

          {/* Optional Uploaded Photo Banner */}
          {selectedCard.photoDataUrl && (
            <div className="rounded-2xl overflow-hidden border border-gray-200 dark:border-neutral-800 bg-neutral-900 shadow-sm">
              <img
                src={selectedCard.photoDataUrl}
                alt={lang === 'en' ? selectedCard.titleEn || selectedCard.title : selectedCard.title}
                className="w-full max-h-56 object-cover"
              />
            </div>
          )}

          {/* Recipe Header Card */}
          <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 shadow-sm space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1.5 min-w-0">
                <h2 className="text-lg font-extrabold text-gray-900 dark:text-white leading-tight">
                  {lang === 'en' ? selectedCard.titleEn || selectedCard.title : selectedCard.title}
                </h2>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${getCategoryBadgeStyle(
                      selectedCard.category
                    )}`}
                  >
                    {getCategoryLabel(selectedCard.category)}
                  </span>

                  {selectedCard.category === 'drinks' && selectedCard.subcategory && (
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                      {selectedCard.subcategory === 'lemonades'
                        ? t.myShift.ttk.subfilterLemonades
                        : selectedCard.subcategory === 'tea_coffee'
                        ? t.myShift.ttk.subfilterTeaCoffee
                        : selectedCard.subcategory === 'cocktails'
                        ? t.myShift.ttk.subfilterCocktails
                        : selectedCard.subcategory}
                    </span>
                  )}

                  {selectedCard.source === 'ai' ? (
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-indigo-100/90 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-300/80 dark:border-indigo-700/60 inline-flex items-center gap-1">
                      <Sparkles className="w-2.5 h-2.5" />
                      <span>{t.myShift.ttk.sourceAi}</span>
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-gray-100 dark:bg-neutral-800 text-gray-600 dark:text-neutral-300 border border-gray-200 dark:border-neutral-700">
                      {t.myShift.ttk.sourceManual}
                    </span>
                  )}
                </div>
              </div>

              <div className="text-right flex-shrink-0 px-2.5 py-1.5 rounded-xl bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60">
                <div className="text-[10px] font-semibold text-blue-600 dark:text-blue-300">
                  {t.myShift.ttk.yieldLabel}
                </div>
                <div className="text-xs font-extrabold font-mono text-blue-900 dark:text-blue-100 tabular-nums">
                  {lang === 'en'
                    ? selectedCard.yieldLabelEn || selectedCard.yieldLabel
                    : selectedCard.yieldLabel}
                </div>
              </div>
            </div>
          </div>

          {/* Ingredients Card */}
          <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 shadow-sm space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
              {t.myShift.ttk.ingredientsHeading}
            </h3>

            <div className="divide-y divide-gray-100 dark:divide-neutral-800">
              {(lang === 'en'
                ? selectedCard.ingredientsEn || selectedCard.ingredients
                : selectedCard.ingredients
              ).map((ing, idx) => (
                <div
                  key={`${selectedCard.id}-ing-${idx}`}
                  className="py-2 first:pt-0.5 last:pb-0.5 flex items-center justify-between gap-3 text-xs"
                >
                  <span className="font-semibold text-gray-800 dark:text-neutral-200">
                    {ing.name}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-teal-600 dark:text-teal-300 flex-shrink-0">
                    {ing.amount}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Preparation Technology Card */}
          <div className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 shadow-sm space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500 dark:text-neutral-400">
              {t.myShift.ttk.technologyHeading}
            </h3>

            {(() => {
              const stepsList =
                lang === 'en'
                  ? selectedCard.stepsEn || selectedCard.steps
                  : selectedCard.steps;
              if (!stepsList || stepsList.length === 0) {
                return (
                  <p className="text-xs text-gray-400 dark:text-neutral-500 italic">
                    {t.myShift.ttk.form.noTechnologyText}
                  </p>
                );
              }
              return (
                <ol className="space-y-2.5">
                  {stepsList.map((step, idx) => (
                    <li
                      key={`${selectedCard.id}-step-${idx}`}
                      className="flex items-start gap-2.5 text-xs text-gray-700 dark:text-neutral-300 leading-relaxed"
                    >
                      <span className="w-5 h-5 rounded-lg bg-neutral-100 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 font-mono font-bold text-[11px] text-gray-700 dark:text-neutral-200 flex items-center justify-center flex-shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              );
            })()}
          </div>

          {/* Action Buttons */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={openCalculator}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#1E88E5] hover:bg-blue-500 active:scale-[0.99] text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20 transition cursor-pointer"
            >
              <Calculator className="w-4 h-4 flex-shrink-0" />
              <span className="truncate">{t.myShift.ttk.recalcBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => openEditForm(selectedCard)}
              className="w-full py-3 px-4 rounded-2xl bg-gray-100 hover:bg-gray-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 active:scale-[0.99] text-gray-800 dark:text-neutral-100 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 border border-gray-200 dark:border-neutral-700 transition cursor-pointer"
            >
              <Pencil className="w-4 h-4 flex-shrink-0 text-gray-500 dark:text-neutral-400" />
              <span>{t.myShift.ttk.editBtn}</span>
            </button>
          </div>
        </div>
      ) : (
        /* ===================================================================== */
        /* MAIN SCREEN: AI TTK DATABASE                                          */
        /* ===================================================================== */
        <div key="ttk-main-list" className="space-y-4">
          {/* Top Navigation & Title */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onBack();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 text-xs font-bold text-gray-800 dark:text-neutral-100 transition cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t.myShift.ttk.backToMyShift}</span>
              </button>

              <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-blue-100/80 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-300/80 dark:border-blue-500/30">
                {t.myShift.betaBadge}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-lg font-extrabold text-gray-900 dark:text-white font-sans flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-indigo-400 flex-shrink-0" />
                  <span>{t.myShift.ttk.title}</span>
                </h2>
                {pointLabel && (
                  <p className="text-xs text-gray-500 dark:text-neutral-400 mt-0.5 flex items-center gap-1.5 truncate">
                    <Store className="w-3.5 h-3.5 text-teal-500 flex-shrink-0" />
                    <span className="truncate">{pointLabel}</span>
                  </p>
                )}
              </div>

              {/* Cloud DB Sync Button */}
              <button
                type="button"
                disabled={isSyncing || isLoadingCards}
                onClick={() => {
                  triggerHaptic('light');
                  loadCardsFromDb(true);
                }}
                title={lang === 'en' ? 'Sync with cloud database' : 'Синхронизировать с облачной БД'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 active:scale-[0.98] text-xs font-bold text-gray-700 dark:text-neutral-200 border border-gray-200/80 dark:border-neutral-700 transition cursor-pointer disabled:opacity-60 flex-shrink-0"
              >
                <RotateCw className={`w-3.5 h-3.5 text-blue-500 ${isSyncing || isLoadingCards ? 'animate-spin' : ''}`} />
                <span className="text-[11px]">
                  {isSyncing
                    ? (lang === 'en' ? 'Syncing...' : 'Синхронизация...')
                    : (lang === 'en' ? 'Cloud sync' : 'Облако')}
                </span>
              </button>
            </div>
          </div>

          {/* Cloud Feedback / Error Alerts */}
          {saveFeedback && (
            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
              <span>{saveFeedback}</span>
            </div>
          )}

          {syncError && (
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-center justify-between gap-2">
              <span className="truncate">{syncError}</span>
              <button
                type="button"
                onClick={() => loadCardsFromDb(true)}
                className="underline text-xs font-bold text-rose-700 dark:text-rose-300 hover:text-rose-900 cursor-pointer flex-shrink-0"
              >
                {lang === 'en' ? 'Retry' : 'Повторить'}
              </button>
            </div>
          )}

          {/* Primary Action Buttons */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={openImportView}
              className="w-full py-3 px-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 active:scale-[0.99] text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-md shadow-indigo-600/20 transition cursor-pointer"
            >
              <FileUp className="w-4 h-4 flex-shrink-0" />
              <span className="truncate">{t.myShift.ttk.importBtn}</span>
            </button>

            <button
              type="button"
              onClick={openCreateForm}
              className="w-full py-2.5 px-3.5 rounded-2xl bg-gray-100 hover:bg-gray-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 active:scale-[0.99] text-gray-800 dark:text-neutral-100 font-bold text-xs flex items-center justify-center gap-1.5 border border-gray-200 dark:border-neutral-700 transition cursor-pointer"
            >
              <span>{t.myShift.ttk.addManualBtn}</span>
            </button>
          </div>

          {/* Search & Horizontal Filter Chips */}
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 dark:text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.myShift.ttk.searchPlaceholder}
                className="w-full bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-800 rounded-2xl pl-9 pr-9 py-2.5 text-xs font-medium text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500 transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-neutral-200 cursor-pointer"
                  aria-label={t.common.cancel}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {filterChips.map((chip) => {
                const isActive = selectedFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setSelectedFilter(chip.id);
                      if (chip.id !== 'drinks') {
                        setSelectedDrinkSubFilter('all_drinks');
                      }
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer flex-shrink-0 border ${
                      isActive
                        ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                        : 'bg-white dark:bg-neutral-900 text-gray-600 dark:text-neutral-300 border-gray-200 dark:border-neutral-800 hover:bg-gray-100 dark:hover:bg-neutral-800'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            {selectedFilter === 'drinks' && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar pt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                {[
                  { id: 'all_drinks', label: t.myShift.ttk.subfilterAllDrinks },
                  { id: 'lemonades', label: t.myShift.ttk.subfilterLemonades },
                  { id: 'tea_coffee', label: t.myShift.ttk.subfilterTeaCoffee },
                  { id: 'cocktails', label: t.myShift.ttk.subfilterCocktails },
                ].map((sub) => {
                  const isActive = selectedDrinkSubFilter === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setSelectedDrinkSubFilter(sub.id as any);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition cursor-pointer flex-shrink-0 border ${
                        isActive
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                          : 'bg-white dark:bg-neutral-900 text-gray-500 dark:text-neutral-400 border-gray-200 dark:border-neutral-800 hover:bg-gray-100 dark:hover:bg-neutral-800'
                      }`}
                    >
                      {sub.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* TTK Cards List */}
          {filteredCards.length > 0 ? (
            <div className="space-y-2.5">
              {filteredCards.map((card) => {
                const createdMs = Date.parse(card.createdAt || '') || 0;
                const updatedMs = Date.parse(card.updatedAt || card.createdAt || '') || 0;
                const isUnreadCard =
                  !dismissedNewIds.has(card.id) &&
                  !isSameTtkAuthor(card, currentUser) &&
                  updatedMs > entrySeenMsRef.current;
                const isUpdatedCard =
                  isUnreadCard && createdMs > 0 && updatedMs - createdMs > 60000;

                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setSelectedCard(card);
                      setDismissedNewIds((prev) => new Set([...prev, card.id]));
                      if (unreadPointCode) markSectionSeen(unreadPointCode, 'ttk');
                    }}
                    className="w-full text-left p-3.5 rounded-2xl bg-white dark:bg-neutral-900 hover:bg-gray-50 dark:hover:bg-neutral-800/75 active:scale-[0.99] border border-gray-100 dark:border-neutral-800 hover:border-blue-400/50 dark:hover:border-blue-500/40 shadow-sm transition cursor-pointer flex items-center justify-between gap-3 group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {card.photoDataUrl ? (
                        <img
                          src={card.photoDataUrl}
                          alt={lang === 'en' ? card.titleEn || card.title : card.title}
                          className="w-11 h-11 rounded-xl object-cover flex-shrink-0 border border-gray-200 dark:border-neutral-700"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-xl bg-neutral-100 dark:bg-neutral-800/90 border border-gray-200/80 dark:border-neutral-700/70 flex items-center justify-center flex-shrink-0">
                          <BookOpen className="w-4 h-4 text-indigo-400" />
                        </div>
                      )}

                      <div className="min-w-0 space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          {isUnreadCard && (
                            <span
                              aria-label={isUpdatedCard ? 'Обновлено' : 'Новое'}
                              className="w-2 h-2 rounded-full bg-rose-500 flex-shrink-0"
                            />
                          )}
                          <span className="text-sm font-extrabold text-gray-900 dark:text-white leading-snug">
                            {lang === 'en' ? card.titleEn || card.title : card.title}
                          </span>
                          {isUnreadCard && (
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-500 dark:text-rose-400 flex-shrink-0">
                              {isUpdatedCard ? 'Обновлено' : 'Новое'}
                            </span>
                          )}

                          {card.source === 'ai' ? (
                            <span className="text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-indigo-100/90 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-300/80 dark:border-indigo-700/60 inline-flex items-center gap-0.5 flex-shrink-0">
                              <Sparkles className="w-2.5 h-2.5" />
                              <span>{t.myShift.ttk.sourceAi}</span>
                            </span>
                          ) : (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-gray-100 dark:bg-neutral-800 text-gray-600 dark:text-neutral-300 border border-gray-200 dark:border-neutral-700 flex-shrink-0">
                              {t.myShift.ttk.sourceManual}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap text-[11px]">
                          <span
                            className={`font-bold px-2 py-0.5 rounded-md border ${getCategoryBadgeStyle(
                              card.category
                            )}`}
                          >
                            {getCategoryLabel(card.category)}
                          </span>
                          <span className="text-gray-500 dark:text-neutral-400 font-medium">
                            {t.myShift.ttk.yieldLabel}{' '}
                            <strong className="font-mono text-gray-800 dark:text-neutral-200 tabular-nums">
                              {lang === 'en'
                                ? card.yieldLabelEn || card.yieldLabel
                                : card.yieldLabel}
                            </strong>
                          </span>
                        </div>
                      </div>
                    </div>

                    <ChevronRight className="w-4 h-4 text-gray-400 dark:text-neutral-500 group-hover:text-blue-500 dark:group-hover:text-blue-300 flex-shrink-0 transition" />
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="p-6 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 text-center space-y-2.5">
              <UtensilsCrossed className="w-7 h-7 text-gray-400 dark:text-neutral-500 mx-auto" />
              <p className="text-xs font-bold text-gray-700 dark:text-neutral-300">
                {t.myShift.ttk.emptySearchTitle}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedFilter('all');
                }}
                className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition cursor-pointer"
              >
                {t.myShift.ttk.resetSearchBtn}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Bottom Sheet Placeholder Modal (shared style with MyShiftTab) */}
      {activeStub && (() => {
        const StubIcon = activeStub.icon;
        return (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
            onClick={() => setActiveStub(null)}
            role="dialog"
            aria-modal="true"
            aria-label={activeStub.title}
          >
            <div
              className="w-full max-w-md bg-white dark:bg-neutral-900 border-t sm:border border-gray-200 dark:border-neutral-800 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Mobile grab handle */}
              <div className="sm:hidden pt-2.5 pb-1 flex justify-center flex-shrink-0">
                <div className="w-10 h-1 rounded-full bg-gray-300 dark:bg-neutral-700" />
              </div>

              {/* Header */}
              <div className="px-4 pt-3 pb-3 border-b border-gray-100 dark:border-neutral-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl border flex items-center justify-center flex-shrink-0 ${activeStub.iconBgClass}`}
                  >
                    <StubIcon className={`w-5 h-5 ${activeStub.iconColorClass}`} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-extrabold text-gray-900 dark:text-white truncate">
                      {activeStub.title}
                    </h3>
                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                      <Sparkles className="w-3 h-3" />
                      <span>{t.myShift.comingSoonBadge}</span>
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setActiveStub(null);
                  }}
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 text-gray-500 dark:text-neutral-300 flex items-center justify-center transition cursor-pointer flex-shrink-0"
                  aria-label={t.common.close}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <div className="p-4 space-y-3">
                <div className="p-3.5 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                    <Crown className="w-3.5 h-3.5" />
                    <span>{t.myShift.comingSoonBadge}</span>
                  </div>
                  <p className="text-xs text-gray-800 dark:text-neutral-200 leading-relaxed font-medium">
                    {activeStub.message}
                  </p>
                </div>

                <p className="text-xs text-gray-600 dark:text-neutral-400 leading-relaxed px-0.5">
                  {activeStub.detail}
                </p>
              </div>

              {/* Footer */}
              <div className="px-4 pb-4 pt-1 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setActiveStub(null);
                  }}
                  className="w-full py-3 px-4 rounded-2xl bg-[#1E88E5] hover:bg-blue-500 active:scale-[0.99] text-white font-extrabold text-sm shadow-lg shadow-blue-600/20 transition cursor-pointer"
                >
                  {t.myShift.acknowledgeBtn}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Delete TTK Confirmation Modal */}
      {showDeleteConfirm && editingCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => setShowDeleteConfirm(false)}
          role="dialog"
          aria-modal="true"
          aria-label={t.myShift.ttk.form.deleteConfirmTitle}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-800 rounded-2xl p-5 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-500 dark:text-rose-400 flex items-center justify-center flex-shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-gray-900 dark:text-white">
                  {t.myShift.ttk.form.deleteConfirmTitle}
                </h3>
                {pointLabel && (
                  <p className="text-xs text-gray-500 dark:text-neutral-400 truncate mt-0.5">
                    {pointLabel}
                  </p>
                )}
              </div>
            </div>

            <p className="text-xs text-gray-700 dark:text-neutral-300 leading-relaxed">
              {t.myShift.ttk.form.deleteConfirmBodyPrefix} «
              <strong className="font-extrabold text-gray-900 dark:text-white">
                {formTitle.trim() ||
                  (lang === 'en'
                    ? editingCard.titleEn || editingCard.title
                    : editingCard.title)}
              </strong>
              » {t.myShift.ttk.form.deleteConfirmBodySuffix}
            </p>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setShowDeleteConfirm(false);
                }}
                className="flex-1 py-2.5 px-3 bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 text-gray-800 dark:text-neutral-200 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                {t.myShift.ttk.form.cancelBtn}
              </button>
              <button
                type="button"
                disabled={isDeletingCard}
                onClick={handleConfirmDeleteTtk}
                className="flex-1 py-2.5 px-3 bg-rose-600 hover:bg-rose-500 active:scale-[0.98] disabled:opacity-60 text-white rounded-xl text-xs font-extrabold transition flex items-center justify-center gap-1.5 shadow cursor-pointer"
              >
                {isDeletingCard ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {isDeletingCard
                    ? (lang === 'en' ? 'Deleting...' : 'Удаление...')
                    : t.myShift.ttk.form.deleteConfirmAction}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Prep Calculator Bottom Sheet */}
      {selectedCard && (
        <TtkCalculatorModal
          isOpen={showCalculator}
          onClose={() => setShowCalculator(false)}
          cardTitle={lang === 'en' ? selectedCard.titleEn || selectedCard.title : selectedCard.title}
          yieldLabel={
            lang === 'en'
              ? selectedCard.yieldLabelEn || selectedCard.yieldLabel
              : selectedCard.yieldLabel
          }
          ingredients={
            lang === 'en'
              ? selectedCard.ingredientsEn || selectedCard.ingredients
              : selectedCard.ingredients
          }
        />
      )}
    </div>
  );
};
