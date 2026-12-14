import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Store,
  UserCheck,
  Users,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addItemToPointChecklistTemplate,
  formatHandoverDateRu,
  formatHandoverDateTimeRu,
  hasCustomPointChecklistTemplate,
  QUICK_NOTE_TEMPLATES,
  resetPointChecklistTemplate,
} from '../../data/handoverDefaults';
import { getTodayIsoDate } from '../../data/revisionDefaults';
import { triggerHaptic } from '../../lib/telegram';
import {
  handoverRepository,
  normalizeHandoverPointCode,
} from '../../services/handoverService';
import { fetchTeamMembersFromSupabase } from '../../services/supabaseService';
import {
  getOrInitSectionLastSeen,
  markSectionSeen,
} from '../../services/unreadIndicatorsService';
import type { User } from '../../types';
import {
  HandoverChecklistCategory,
  HandoverStorageMode,
  HandoverTaskPriority,
  ShiftHandover,
  ShiftHandoverBundle,
} from '../../types/handover';
import { CashAndKeysCard } from './CashAndKeysCard';
import { HandoverChecklistCard } from './HandoverChecklistCard';
import { HandoverHistoryList } from './HandoverHistoryList';
import { HandoverTasksCard } from './HandoverTasksCard';

interface HandoverModuleProps {
  currentUser: User | null;
  pointCode?: string;
  initialHandoverId?: string | null;
  onBack: () => void;
}

type HandoverViewMode = 'current' | 'history';

export const HandoverModule: React.FC<HandoverModuleProps> = ({
  currentUser,
  pointCode,
  initialHandoverId,
  onBack,
}) => {
  const resolvedPointCode = normalizeHandoverPointCode(
    pointCode ||
      (currentUser as (User & { point_code?: string }) | null)?.point_code ||
      currentUser?.workplace_code ||
      currentUser?.raw_point_code ||
      ''
  );

  const pointBadgeLabel =
    currentUser?.workplace_name &&
    resolvedPointCode &&
    currentUser.workplace_name !== resolvedPointCode
      ? `${currentUser.workplace_name} (${resolvedPointCode})`
      : currentUser?.workplace_name || resolvedPointCode;

  const actorName = (currentUser?.name || currentUser?.username || 'Сотрудник').trim();
  const actorRole = (currentUser?.role_title || '').trim();
  const currentActorLabel = actorRole ? `${actorName} (${actorRole})` : actorName;

  const [bundles, setBundles] = useState<ShiftHandoverBundle[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [viewMode, setViewMode] = useState<HandoverViewMode>('current');
  const [storageMode, setStorageMode] = useState<HandoverStorageMode>('supabase');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [teamMembers, setTeamMembers] = useState<User[]>([]);

  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [isSavingHandover, setIsSavingHandover] = useState(false);
  const [isAcknowledging, setIsAcknowledging] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isCustomTemplate, setIsCustomTemplate] = useState(() =>
    hasCustomPointChecklistTemplate(resolvedPointCode)
  );
  const entrySeenMsRef = useRef<number>(0);
  const [ownAddedTaskIds, setOwnAddedTaskIds] = useState<Set<string>>(() => new Set());

  const pendingFieldTimersRef = useRef<Map<string, number>>(new Map());
  const pendingFieldPatchesRef = useRef<
    Map<
      string,
      Partial<
        Pick<
          ShiftHandover,
          | 'shift_date'
          | 'from_employee'
          | 'to_employee'
          | 'cash_register_status'
          | 'keys_status'
          | 'general_notes'
        >
      >
    >
  >(new Map());

  const pendingCommentTimersRef = useRef<Map<string, number>>(new Map());
  const pendingCommentValuesRef = useRef<Map<string, string>>(new Map());

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  const flushPendingSaves = useCallback(async () => {
    if (!resolvedPointCode) return;

    for (const timerId of pendingFieldTimersRef.current.values()) {
      window.clearTimeout(timerId);
    }
    pendingFieldTimersRef.current.clear();
    const fieldEntries = Array.from(pendingFieldPatchesRef.current.entries());
    pendingFieldPatchesRef.current.clear();

    for (const timerId of pendingCommentTimersRef.current.values()) {
      window.clearTimeout(timerId);
    }
    pendingCommentTimersRef.current.clear();
    const commentEntries = Array.from(pendingCommentValuesRef.current.entries());
    pendingCommentValuesRef.current.clear();

    await Promise.all([
      ...fieldEntries.map(([handoverId, patch]) =>
        handoverRepository
          .saveHandoverDetails(resolvedPointCode, handoverId, patch)
          .then(({ storageMode: mode }) => setStorageMode(mode))
          .catch((err) => {
            console.error('Failed to flush handover patch:', err);
            showToast(err instanceof Error ? err.message : 'Не удалось сохранить изменения');
          })
      ),
      ...commentEntries.map(([itemId, comment]) =>
        handoverRepository
          .updateChecklistItem(resolvedPointCode, itemId, { comment })
          .then(({ storageMode: mode }) => setStorageMode(mode))
          .catch((err) => {
            console.error('Failed to flush checklist comment:', err);
            showToast(err instanceof Error ? err.message : 'Не удалось сохранить комментарий');
          })
      ),
    ]);
  }, [resolvedPointCode, showToast]);

  const scheduleHandoverPatch = useCallback(
    (
      handoverId: string,
      patch: Partial<
        Pick<
          ShiftHandover,
          | 'shift_date'
          | 'from_employee'
          | 'to_employee'
          | 'cash_register_status'
          | 'keys_status'
          | 'general_notes'
        >
      >
    ) => {
      if (!resolvedPointCode) return;
      const prevPatch = pendingFieldPatchesRef.current.get(handoverId) ?? {};
      pendingFieldPatchesRef.current.set(handoverId, { ...prevPatch, ...patch });

      const existingTimer = pendingFieldTimersRef.current.get(handoverId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }

      const timerId = window.setTimeout(() => {
        pendingFieldTimersRef.current.delete(handoverId);
        const latestPatch = pendingFieldPatchesRef.current.get(handoverId);
        pendingFieldPatchesRef.current.delete(handoverId);
        if (!latestPatch) return;
        void handoverRepository
          .saveHandoverDetails(resolvedPointCode, handoverId, latestPatch)
          .then(({ updatedAt, storageMode: mode }) => {
            setStorageMode(mode);
            setBundles((prev) =>
              prev.map((b) =>
                b.handover.id === handoverId
                  ? { ...b, handover: { ...b.handover, updated_at: updatedAt } }
                  : b
              )
            );
          })
          .catch((err) => {
            console.error('Failed to auto-save handover details:', err);
            showToast(err instanceof Error ? err.message : 'Ошибка автосохранения');
          });
      }, 450);

      pendingFieldTimersRef.current.set(handoverId, timerId);
    },
    [resolvedPointCode, showToast]
  );

  const scheduleChecklistCommentSave = useCallback(
    (itemId: string, comment: string) => {
      if (!resolvedPointCode) return;
      pendingCommentValuesRef.current.set(itemId, comment);

      const existingTimer = pendingCommentTimersRef.current.get(itemId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }

      const timerId = window.setTimeout(() => {
        pendingCommentTimersRef.current.delete(itemId);
        const latestComment = pendingCommentValuesRef.current.get(itemId);
        pendingCommentValuesRef.current.delete(itemId);
        if (latestComment === undefined) return;
        void handoverRepository
          .updateChecklistItem(resolvedPointCode, itemId, { comment: latestComment })
          .then(({ storageMode: mode }) => setStorageMode(mode))
          .catch((err) => {
            console.error('Failed to save checklist comment:', err);
            showToast(err instanceof Error ? err.message : 'Ошибка сохранения комментария');
          });
      }, 450);

      pendingCommentTimersRef.current.set(itemId, timerId);
    },
    [resolvedPointCode, showToast]
  );

  useEffect(() => {
    return () => {
      void flushPendingSaves();
    };
  }, [flushPendingSaves]);

  const loadAll = useCallback(async () => {
    if (!resolvedPointCode) {
      setLoadError('Не удалось определить код точки. Выберите точку в профиле.');
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      const [{ bundles: loaded, storageMode: mode }, members] = await Promise.all([
        handoverRepository.loadHandovers(resolvedPointCode, {
          defaultFromEmployee: actorName,
        }),
        fetchTeamMembersFromSupabase(resolvedPointCode).catch(() => [] as User[]),
      ]);
      setBundles(loaded);
      setStorageMode(mode);
      setTeamMembers(members);
      setActiveId((prev) =>
        initialHandoverId && loaded.some((b) => b.handover.id === initialHandoverId)
          ? initialHandoverId
          : prev && loaded.some((b) => b.handover.id === prev)
            ? prev
            : loaded[0]?.handover.id || ''
      );
      if (initialHandoverId && loaded.some((b) => b.handover.id === initialHandoverId)) {
        setViewMode('current');
      }
      setIsCustomTemplate(hasCustomPointChecklistTemplate(resolvedPointCode));
    } catch (err) {
      console.error('Failed to load shift handovers:', err);
      setLoadError(
        err instanceof Error ? err.message : 'Не удалось загрузить передачи смен.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [resolvedPointCode, actorName, initialHandoverId]);

  useEffect(() => {
    if (resolvedPointCode) {
      const prevSeenIso = getOrInitSectionLastSeen(resolvedPointCode, 'handover');
      entrySeenMsRef.current = Date.parse(prevSeenIso) || 0;
      markSectionSeen(resolvedPointCode, 'handover');
    }
    setOwnAddedTaskIds(new Set());
    void loadAll();
  }, [loadAll, resolvedPointCode]);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(t);
  }, [toastMessage]);

  useEffect(() => {
    if (!justSaved) return;
    const t = window.setTimeout(() => setJustSaved(false), 2200);
    return () => window.clearTimeout(t);
  }, [justSaved]);

  const activeBundle = useMemo(
    () => bundles.find((b) => b.handover.id === activeId) ?? bundles[0] ?? null,
    [bundles, activeId]
  );

  const previousOpenTasks = useMemo(() => {
    if (!activeBundle) return [];
    const activeIndex = bundles.findIndex((b) => b.handover.id === activeBundle.handover.id);
    if (activeIndex < 0) return [];
    for (let i = activeIndex + 1; i < bundles.length; i++) {
      const open = bundles[i].tasks.filter((t) => !t.is_completed);
      if (open.length > 0) return open;
    }
    return [];
  }, [bundles, activeBundle]);

  const colleagueNames = useMemo(() => {
    const names = new Set<string>();
    if (actorName) names.add(actorName);
    for (const member of teamMembers) {
      const n = (member.name || member.username || '').trim();
      if (n) names.add(n);
    }
    return Array.from(names);
  }, [teamMembers, actorName]);

  const updateActiveBundle = useCallback(
    (updater: (current: ShiftHandoverBundle) => ShiftHandoverBundle) => {
      if (!activeBundle) return;
      const targetId = activeBundle.handover.id;
      setBundles((prev) =>
        prev.map((b) => (b.handover.id === targetId ? updater(b) : b))
      );
    },
    [activeBundle]
  );

  const handleFieldChange = (
    patch: Partial<
      Pick<
        ShiftHandover,
        | 'shift_date'
        | 'from_employee'
        | 'to_employee'
        | 'cash_register_status'
        | 'keys_status'
        | 'general_notes'
      >
    >
  ) => {
    if (!activeBundle) return;
    const now = new Date().toISOString();
    updateActiveBundle((curr) => ({
      ...curr,
      handover: {
        ...curr.handover,
        ...patch,
        updated_at: now,
      },
    }));
    scheduleHandoverPatch(activeBundle.handover.id, patch);
  };

  const handleCreateNewHandover = async () => {
    if (!resolvedPointCode || isCreatingNew) return;
    setIsCreatingNew(true);
    try {
      await flushPendingSaves();
      const { bundle, storageMode: mode } = await handoverRepository.createHandover(
        resolvedPointCode,
        {
          shiftDate: getTodayIsoDate(),
          fromEmployee: actorName,
        }
      );
      setStorageMode(mode);
      setBundles((prev) => [bundle, ...prev]);
      setActiveId(bundle.handover.id);
      setViewMode('current');
      markSectionSeen(resolvedPointCode, 'handover');
      triggerHaptic('success');
      showToast(`Создана новая передача смены от ${formatHandoverDateRu(bundle.handover.shift_date)}`);
    } catch (err) {
      triggerHaptic('error');
      showToast(err instanceof Error ? err.message : 'Не удалось создать новую смену');
    } finally {
      setIsCreatingNew(false);
    }
  };

  const handleSaveHandover = async () => {
    if (!activeBundle || !resolvedPointCode || isSavingHandover) return;
    setIsSavingHandover(true);
    try {
      await flushPendingSaves();
      const { handover } = activeBundle;
      const { updatedAt, storageMode: mode } = await handoverRepository.saveHandoverDetails(
        resolvedPointCode,
        handover.id,
        {
          shift_date: handover.shift_date,
          from_employee: handover.from_employee,
          to_employee: handover.to_employee,
          cash_register_status: handover.cash_register_status,
          keys_status: handover.keys_status,
          general_notes: handover.general_notes,
        }
      );
      setStorageMode(mode);
      updateActiveBundle((curr) => ({
        ...curr,
        handover: { ...curr.handover, updated_at: updatedAt },
      }));
      markSectionSeen(resolvedPointCode, 'handover');
      setJustSaved(true);
      triggerHaptic('success');
      showToast(
        mode === 'supabase'
          ? 'Передача смены сохранена в Supabase'
          : 'Передача смены сохранена локально'
      );
    } catch (err) {
      triggerHaptic('error');
      showToast(err instanceof Error ? err.message : 'Не удалось сохранить передачу смены');
    } finally {
      setIsSavingHandover(false);
    }
  };

  const handleAcknowledgeShift = async () => {
    if (!activeBundle || !resolvedPointCode || isAcknowledging) return;
    setIsAcknowledging(true);
    try {
      await flushPendingSaves();
      const { handover } = activeBundle;
      await handoverRepository.saveHandoverDetails(resolvedPointCode, handover.id, {
        shift_date: handover.shift_date,
        from_employee: handover.from_employee,
        to_employee: handover.to_employee,
        cash_register_status: handover.cash_register_status,
        keys_status: handover.keys_status,
        general_notes: handover.general_notes,
      });

      const {
        acknowledged_by,
        acknowledged_at,
        updated_at,
        storageMode: mode,
      } = await handoverRepository.acknowledgeHandover(
        resolvedPointCode,
        handover.id,
        currentActorLabel
      );

      setStorageMode(mode);
      updateActiveBundle((curr) => ({
        ...curr,
        handover: {
          ...curr.handover,
          to_employee: curr.handover.to_employee.trim() || actorName,
          is_acknowledged: true,
          acknowledged_by,
          acknowledged_at,
          updated_at,
        },
      }));

      // Persist inferred to_employee if it was empty before acceptance
      if (!handover.to_employee.trim()) {
        await handoverRepository.saveHandoverDetails(resolvedPointCode, handover.id, {
          to_employee: actorName,
        });
      }

      markSectionSeen(resolvedPointCode, 'handover');
      triggerHaptic('success');
      showToast(`Смена принята (${acknowledged_by})`);
    } catch (err) {
      triggerHaptic('error');
      showToast(err instanceof Error ? err.message : 'Не удалось подтвердить приём смены');
    } finally {
      setIsAcknowledging(false);
    }
  };

  // Checklist actions
  const handleToggleChecklistItem = async (itemId: string, nextDone: boolean) => {
    if (!resolvedPointCode || !activeBundle) return;
    triggerHaptic('light');
    updateActiveBundle((curr) => ({
      ...curr,
      checklist: curr.checklist.map((it) =>
        it.id === itemId ? { ...it, is_done: nextDone } : it
      ),
    }));
    try {
      const { storageMode: mode } = await handoverRepository.updateChecklistItem(
        resolvedPointCode,
        itemId,
        { is_done: nextDone }
      );
      setStorageMode(mode);
    } catch (err) {
      updateActiveBundle((curr) => ({
        ...curr,
        checklist: curr.checklist.map((it) =>
          it.id === itemId ? { ...it, is_done: !nextDone } : it
        ),
      }));
      showToast(err instanceof Error ? err.message : 'Не удалось обновить пункт чек-листа');
    }
  };

  const handleUpdateChecklistComment = (itemId: string, comment: string) => {
    updateActiveBundle((curr) => ({
      ...curr,
      checklist: curr.checklist.map((it) =>
        it.id === itemId ? { ...it, comment } : it
      ),
    }));
    scheduleChecklistCommentSave(itemId, comment);
  };

  const handleAddChecklistItem = async (payload: {
    title: string;
    category: HandoverChecklistCategory;
    saveToTemplate: boolean;
  }) => {
    if (!activeBundle || !resolvedPointCode) return;
    const nextOrder =
      activeBundle.checklist.reduce((max, it) => Math.max(max, it.sort_order), -1) + 1;

    try {
      const { item, storageMode: mode } = await handoverRepository.addChecklistItem(
        resolvedPointCode,
        activeBundle.handover.id,
        {
          title: payload.title,
          category: payload.category,
          sortOrder: nextOrder,
        }
      );
      setStorageMode(mode);
      updateActiveBundle((curr) => ({
        ...curr,
        checklist: [...curr.checklist, item],
      }));

      if (payload.saveToTemplate) {
        addItemToPointChecklistTemplate(resolvedPointCode, {
          title: payload.title,
          category: payload.category,
        });
        setIsCustomTemplate(true);
      }

      triggerHaptic('success');
      showToast(
        payload.saveToTemplate
          ? 'Пункт добавлен и сохранён в шаблон точки'
          : 'Пункт добавлен в текущую смену'
      );
    } catch (err) {
      triggerHaptic('error');
      showToast(err instanceof Error ? err.message : 'Не удалось добавить пункт чек-листа');
    }
  };

  const handleDeleteChecklistItem = async (itemId: string) => {
    if (!activeBundle || !resolvedPointCode) return;
    const prevList = activeBundle.checklist;
    updateActiveBundle((curr) => ({
      ...curr,
      checklist: curr.checklist.filter((it) => it.id !== itemId),
    }));
    try {
      const { storageMode: mode } = await handoverRepository.deleteChecklistItem(
        resolvedPointCode,
        itemId
      );
      setStorageMode(mode);
    } catch (err) {
      updateActiveBundle((curr) => ({ ...curr, checklist: prevList }));
      showToast(err instanceof Error ? err.message : 'Не удалось удалить пункт чек-листа');
    }
  };

  const handleResetTemplate = () => {
    if (!resolvedPointCode) return;
    resetPointChecklistTemplate(resolvedPointCode);
    setIsCustomTemplate(false);
    showToast('Шаблон чек-листа точки сброшен к стандартному для новых смен');
  };

  // Tasks actions
  const handleAddTask = async (payload: {
    title: string;
    priority: HandoverTaskPriority;
  }) => {
    if (!activeBundle || !resolvedPointCode) return;
    try {
      const { task, storageMode: mode } = await handoverRepository.addTask(
        resolvedPointCode,
        activeBundle.handover.id,
        payload
      );
      setStorageMode(mode);
      setOwnAddedTaskIds((prev) => new Set([...prev, task.id]));
      markSectionSeen(resolvedPointCode, 'handover');
      updateActiveBundle((curr) => ({
        ...curr,
        tasks: [...curr.tasks, task],
      }));
      triggerHaptic('success');
    } catch (err) {
      triggerHaptic('error');
      showToast(err instanceof Error ? err.message : 'Не удалось добавить задачу');
    }
  };

  const handleToggleTaskCompleted = async (taskId: string, nextCompleted: boolean) => {
    if (!activeBundle || !resolvedPointCode) return;
    const completedBy = nextCompleted ? currentActorLabel : null;
    triggerHaptic('light');
    updateActiveBundle((curr) => ({
      ...curr,
      tasks: curr.tasks.map((t) =>
        t.id === taskId
          ? { ...t, is_completed: nextCompleted, completed_by: completedBy }
          : t
      ),
    }));
    try {
      const { storageMode: mode } = await handoverRepository.updateTask(
        resolvedPointCode,
        taskId,
        {
          is_completed: nextCompleted,
          completed_by: completedBy,
        }
      );
      setStorageMode(mode);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось обновить статус задачи');
      void loadAll();
    }
  };

  const handleToggleTaskPriority = async (
    taskId: string,
    nextPriority: HandoverTaskPriority
  ) => {
    if (!activeBundle || !resolvedPointCode) return;
    updateActiveBundle((curr) => ({
      ...curr,
      tasks: curr.tasks.map((t) =>
        t.id === taskId ? { ...t, priority: nextPriority } : t
      ),
    }));
    try {
      const { storageMode: mode } = await handoverRepository.updateTask(
        resolvedPointCode,
        taskId,
        { priority: nextPriority }
      );
      setStorageMode(mode);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось обновить приоритет');
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!activeBundle || !resolvedPointCode) return;
    const prevTasks = activeBundle.tasks;
    updateActiveBundle((curr) => ({
      ...curr,
      tasks: curr.tasks.filter((t) => t.id !== taskId),
    }));
    try {
      const { storageMode: mode } = await handoverRepository.deleteTask(
        resolvedPointCode,
        taskId
      );
      setStorageMode(mode);
    } catch (err) {
      updateActiveBundle((curr) => ({ ...curr, tasks: prevTasks }));
      showToast(err instanceof Error ? err.message : 'Не удалось удалить задачу');
    }
  };

  const handleCarryOverPreviousTasks = async () => {
    if (!activeBundle || !resolvedPointCode || previousOpenTasks.length === 0) return;
    try {
      const { tasks, storageMode: mode } = await handoverRepository.carryOverTasks(
        resolvedPointCode,
        activeBundle.handover.id,
        previousOpenTasks.map((t) => ({ title: t.title, priority: t.priority }))
      );
      setStorageMode(mode);
      updateActiveBundle((curr) => ({
        ...curr,
        tasks: [...curr.tasks, ...tasks],
      }));
      triggerHaptic('success');
      showToast(`Перенесено задач с прошлой смены: ${tasks.length}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось перенести задачи');
    }
  };

  const handleSelectHistoryHandover = async (handoverId: string) => {
    await flushPendingSaves();
    setActiveId(handoverId);
    setViewMode('current');
  };

  const handleDeleteHandover = async (handoverId: string) => {
    if (!resolvedPointCode || bundles.length <= 1) return;
    try {
      const { storageMode: mode } = await handoverRepository.deleteHandover(
        resolvedPointCode,
        handoverId
      );
      setStorageMode(mode);
      setBundles((prev) => {
        const filtered = prev.filter((b) => b.handover.id !== handoverId);
        if (activeId === handoverId && filtered[0]) {
          setActiveId(filtered[0].handover.id);
        }
        return filtered;
      });
      showToast('Запись передачи смены удалена');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось удалить смену');
    }
  };

  const appendQuickNote = (snippetText: string) => {
    if (!activeBundle) return;
    const currNotes = activeBundle.handover.general_notes;
    const prefix = currNotes.trim() ? `${currNotes.trimEnd()}\n` : '';
    handleFieldChange({ general_notes: `${prefix}${snippetText}` });
  };

  if (isLoading) {
    return (
      <div className="min-h-[60vh] bg-[#0D1117] text-[#F0F6FC] rounded-3xl border border-[#30363D] px-4 py-12 flex flex-col items-center justify-center gap-3 text-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#F59E0B]" />
        <p className="text-xs font-semibold text-[#8B949E]">
          Загрузка журнала передачи смены...
        </p>
      </div>
    );
  }

  if (loadError || !activeBundle) {
    return (
      <div className="bg-[#0D1117] text-[#F0F6FC] rounded-3xl border border-[#30363D] p-4 space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#161B22] border border-[#30363D] text-xs font-semibold text-[#F0F6FC] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#60A5FA]" />
          <span>Назад в Premium</span>
        </button>

        <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 space-y-3 text-center">
          <AlertCircle className="w-7 h-7 text-red-400 mx-auto" />
          <p className="text-xs text-red-200 leading-relaxed">
            {loadError || 'Не удалось загрузить данные передачи смены.'}
          </p>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="min-h-[38px] px-4 rounded-xl bg-[#21262D] hover:bg-[#30363D] text-xs font-semibold text-[#F0F6FC] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Повторить</span>
          </button>
        </div>
      </div>
    );
  }

  const { handover, checklist, tasks } = activeBundle;
  const checklistDoneCount = checklist.filter((c) => c.is_done).length;
  const tasksDoneCount = tasks.filter((t) => t.is_completed).length;

  return (
    <div className="min-h-full bg-[#0D1117] text-[#F0F6FC] pb-24">
      <div className="px-3 pt-3 space-y-3.5">
        {/* Header Bar */}
        <header className="bg-[#161B22] border border-[#30363D] rounded-2xl p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                void flushPendingSaves().finally(onBack);
              }}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0D1117] border border-[#30363D] hover:border-[#484F58] text-xs font-semibold text-[#F0F6FC] transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#60A5FA]" />
              <span>Назад в Premium</span>
            </button>

            {pointBadgeLabel && (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#34D399] min-w-0">
                <Store className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{pointBadgeLabel}</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-500/12 border border-amber-500/30 flex items-center justify-center shrink-0">
                <ArrowLeftRight className="w-5 h-5 text-amber-400" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-[#F0F6FC] tracking-tight leading-tight truncate">
                  Передача смены
                </h1>
                <p className="text-xs text-[#8B949E] truncate mt-0.5 tabular-nums inline-flex items-center gap-1.5">
                  {!handover.is_acknowledged && (
                    <span
                      aria-label="Смена не принята"
                      className="w-2 h-2 rounded-full bg-rose-500 shrink-0"
                    />
                  )}
                  <span>
                    Смена от {formatHandoverDateRu(handover.shift_date)} ·{' '}
                    {handover.is_acknowledged ? 'Принята' : 'В работе (не принята)'}
                  </span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleCreateNewHandover()}
              disabled={isCreatingNew}
              className="min-h-[38px] px-3 rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-[#052E1E] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
            >
              {isCreatingNew ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>Новая</span>
            </button>
          </div>

          {/* Current / History Switcher */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0D1117] border border-[#30363D]">
            <button
              type="button"
              onClick={() => setViewMode('current')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                viewMode === 'current'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#8B949E] hover:text-[#F0F6FC]'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>Текущая смена</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void flushPendingSaves();
                setViewMode('history');
              }}
              className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                viewMode === 'history'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#8B949E] hover:text-[#F0F6FC]'
              }`}
            >
              <History className="w-3.5 h-3.5 shrink-0" />
              <span className="tabular-nums">История ({bundles.length})</span>
            </button>
          </div>
        </header>

        {storageMode === 'local_fallback' && (
          <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 leading-relaxed">
            Таблицы передачи смены ещё не созданы в Supabase — записи сохраняются локально на
            устройстве. Выполните SQL-скрипт <span className="font-mono">supabase_shift_handover.sql</span> в
            Supabase для синхронизации между сотрудниками точки.
          </div>
        )}

        {viewMode === 'history' ? (
          <HandoverHistoryList
            bundles={bundles}
            activeHandoverId={handover.id}
            onSelectHandover={(id) => void handleSelectHistoryHandover(id)}
            onDeleteHandover={(id) => void handleDeleteHandover(id)}
          />
        ) : (
          <>
            {/* Acknowledgement Banner */}
            {handover.is_acknowledged && (
              <div className="p-3 rounded-2xl bg-[#10B981]/12 border border-[#10B981]/40 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  <div className="font-semibold text-[#34D399]">Смена принята</div>
                  <div className="text-[#C9D1D9]">
                    Принял(а): {handover.acknowledged_by || handover.to_employee || 'Сменщик'}
                    {handover.acknowledged_at
                      ? ` · ${formatHandoverDateTimeRu(handover.acknowledged_at)}`
                      : ''}
                  </div>
                </div>
              </div>
            )}

            {/* Shift Date & Participants */}
            <section
              aria-label="Дата и участники смены"
              className="bg-[#161B22] border border-[#30363D] rounded-2xl p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#60A5FA] shrink-0" />
                  <h2 className="text-sm font-semibold text-[#F0F6FC]">Дата и сменщики</h2>
                </div>
                <div className="inline-flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5 text-[#8B949E]" />
                  <input
                    type="date"
                    value={handover.shift_date}
                    onChange={(e) => handleFieldChange({ shift_date: e.target.value })}
                    aria-label="Дата смены"
                    className="bg-[#0D1117] border border-[#30363D] focus:border-[#2563EB] rounded-lg px-2 py-1 text-xs tabular-nums text-[#F0F6FC] outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-[#8B949E]">
                    Кто сдаёт смену
                  </label>
                  <input
                    type="text"
                    value={handover.from_employee}
                    onChange={(e) => handleFieldChange({ from_employee: e.target.value })}
                    placeholder="Имя сотрудника..."
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#0D1117] border border-[#30363D] focus:border-[#2563EB] text-xs sm:text-sm text-[#F0F6FC] placeholder-[#6E7681] outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-[#8B949E]">
                    Кому передаём (сменщик)
                  </label>
                  <input
                    type="text"
                    value={handover.to_employee}
                    onChange={(e) => handleFieldChange({ to_employee: e.target.value })}
                    placeholder="Имя принимающего смену..."
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#0D1117] border border-[#30363D] focus:border-[#2563EB] text-xs sm:text-sm text-[#F0F6FC] placeholder-[#6E7681] outline-none"
                  />
                </div>
              </div>

              {colleagueNames.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="text-[11px] text-[#8B949E]">Сотрудники точки:</span>
                  {colleagueNames.slice(0, 8).map((personName) => (
                    <button
                      key={personName}
                      type="button"
                      onClick={() => {
                        if (!handover.from_employee.trim()) {
                          handleFieldChange({ from_employee: personName });
                        } else {
                          handleFieldChange({ to_employee: personName });
                        }
                      }}
                      className="min-h-[28px] px-2 py-0.5 rounded-lg bg-[#0D1117] hover:bg-[#21262D] border border-[#30363D] text-[11px] text-[#C9D1D9] transition-colors cursor-pointer"
                    >
                      {personName}
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Cash & Keys */}
            <CashAndKeysCard
              cashRegisterStatus={handover.cash_register_status}
              keysStatus={handover.keys_status}
              onChangeCashStatus={(val) => handleFieldChange({ cash_register_status: val })}
              onChangeKeysStatus={(val) => handleFieldChange({ keys_status: val })}
            />

            {/* Checklist */}
            <HandoverChecklistCard
              items={checklist}
              isCustomTemplate={isCustomTemplate}
              onToggleItem={(id, next) => void handleToggleChecklistItem(id, next)}
              onUpdateComment={handleUpdateChecklistComment}
              onAddItem={(payload) => void handleAddChecklistItem(payload)}
              onDeleteItem={(id) => void handleDeleteChecklistItem(id)}
              onResetTemplate={handleResetTemplate}
            />

            {/* Tasks */}
            <HandoverTasksCard
              tasks={tasks}
              previousOpenTasks={previousOpenTasks}
              newTaskIds={
                new Set(
                  tasks
                    .filter(
                      (t) =>
                        !ownAddedTaskIds.has(t.id) &&
                        (Date.parse(t.created_at) || 0) > entrySeenMsRef.current
                    )
                    .map((t) => t.id)
                )
              }
              onAddTask={(payload) => void handleAddTask(payload)}
              onToggleTaskCompleted={(id, next) =>
                void handleToggleTaskCompleted(id, next)
              }
              onToggleTaskPriority={(id, next) =>
                void handleToggleTaskPriority(id, next)
              }
              onDeleteTask={(id) => void handleDeleteTask(id)}
              onCarryOverPreviousTasks={() => void handleCarryOverPreviousTasks()}
            />

            {/* Free Comment / Notes */}
            <section
              aria-label="Свободный комментарий по смене"
              className="bg-[#161B22] border border-[#30363D] rounded-2xl p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#F0F6FC]">
                  Комментарий и важные мелочи по смене
                </h2>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_NOTE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => appendQuickNote(tpl.text)}
                    className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#0D1117] hover:bg-[#21262D] border border-[#30363D] text-[11px] text-[#C9D1D9] transition-colors cursor-pointer"
                  >
                    + {tpl.label}
                  </button>
                ))}
              </div>

              <textarea
                value={handover.general_notes}
                onChange={(e) => handleFieldChange({ general_notes: e.target.value })}
                rows={4}
                placeholder="Что закончилось (лёд, стаканы, заготовки), поломки оборудования, особые гости или брони на завтра..."
                aria-label="Свободный комментарий по смене"
                className="w-full p-3 rounded-xl bg-[#0D1117] border border-[#30363D] focus:border-[#2563EB] text-xs sm:text-sm text-[#F0F6FC] placeholder-[#6E7681] outline-none resize-y"
              />
            </section>

            {/* Embedded Bottom Action Bar (leaves ЧасПик bottom nav free) */}
            <div className="bg-[#161B22] border border-[#30363D] rounded-2xl p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-[#8B949E]">
                <span>
                  Чек-лист:{' '}
                  <strong className="text-[#10B981] tabular-nums">
                    {checklistDoneCount}/{checklist.length}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Задачи:{' '}
                  <strong className="text-[#F0F6FC] tabular-nums">
                    {tasksDoneCount}/{tasks.length}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  {handover.is_acknowledged ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" />
                      <strong className="text-[#10B981]">Принята</strong>
                    </>
                  ) : (
                    <>
                      <Clock className="w-3.5 h-3.5 text-amber-400" />
                      <strong className="text-amber-300">Ожидает приёма</strong>
                    </>
                  )}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveHandover()}
                  disabled={isSavingHandover}
                  className={`flex items-center justify-center gap-1.5 min-h-[46px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                    justSaved
                      ? 'bg-[#10B981]/15 border-[#10B981] text-[#10B981]'
                      : 'bg-[#21262D] hover:bg-[#30363D] border-[#30363D] text-[#F0F6FC]'
                  }`}
                >
                  {isSavingHandover ? (
                    <>
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                      <span>Сохранение...</span>
                    </>
                  ) : justSaved ? (
                    <>
                      <Check className="w-4 h-4 shrink-0" />
                      <span>Сохранено</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4 shrink-0" />
                      <span>Сохранить передачу смены</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void handleAcknowledgeShift()}
                  disabled={isAcknowledging}
                  className={`flex items-center justify-center gap-1.5 min-h-[46px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                    handover.is_acknowledged
                      ? 'bg-[#10B981]/18 hover:bg-[#10B981]/25 border border-[#10B981]/60 text-[#34D399]'
                      : 'bg-[#10B981] hover:bg-[#059669] active:scale-[0.99] text-[#052E1E]'
                  }`}
                >
                  {isAcknowledging ? (
                    <>
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                      <span>Фиксация...</span>
                    </>
                  ) : handover.is_acknowledged ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Принято · Обновить подпись</span>
                    </>
                  ) : (
                    <>
                      <UserCheck className="w-4 h-4 shrink-0" />
                      <span>Принять смену</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-[#1C2128] border border-[#30363D] shadow-xl text-xs text-[#F0F6FC] max-w-[90vw] text-center"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
};
