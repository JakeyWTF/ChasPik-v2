import {
  getPointChecklistTemplate,
  normalizeChecklistCategory,
} from '../data/handoverDefaults';
import { createUuid, getTodayIsoDate } from '../data/revisionDefaults';
import { supabase } from '../lib/supabase';
import {
  HandoverChecklistCategory,
  HandoverStorageMode,
  HandoverTaskPriority,
  ShiftHandover,
  ShiftHandoverBundle,
  ShiftHandoverChecklistItem,
  ShiftHandoverTask,
} from '../types/handover';

const TABLE_HANDOVERS = 'shift_handovers';
const TABLE_CHECKLIST = 'shift_handover_checklist';
const TABLE_TASKS = 'shift_handover_tasks';
const LOCAL_STORAGE_PREFIX = 'chaspik_handover_local_v1_';

interface HandoverRow {
  id: string;
  point_code: string;
  shift_date: string;
  from_employee: string | null;
  to_employee: string | null;
  cash_register_status: string | null;
  keys_status: string | null;
  general_notes: string | null;
  is_acknowledged: boolean | null;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ChecklistRow {
  id: string;
  handover_id: string;
  point_code: string;
  title: string;
  category: string | null;
  is_done: boolean | null;
  comment: string | null;
  sort_order: number | null;
  created_at?: string;
}

interface TaskRow {
  id: string;
  handover_id: string;
  point_code: string;
  title: string;
  priority: string | null;
  is_completed: boolean | null;
  completed_by: string | null;
  created_at: string;
}

let useLocalFallback = false;

export function normalizeHandoverPointCode(pointCode: string): string {
  return String(pointCode || '')
    .trim()
    .toUpperCase();
}

function getErrorMeta(err: unknown): { code: string; message: string; combined: string } {
  const obj = (err && typeof err === 'object' ? err : {}) as {
    code?: string;
    message?: string;
    details?: string;
    hint?: string;
    status?: number;
  };
  const code = String(obj.code || '').trim();
  const message = String(obj.message || '').trim();
  const combined = [code, message, obj.details, obj.hint, obj.status ? String(obj.status) : '']
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return { code, message, combined };
}

function isMissingHandoverTableError(err: unknown): boolean {
  const { code, combined } = getErrorMeta(err);
  if (code === '42P01' || code === 'PGRST205') return true;
  if (
    combined.includes('relation') &&
    combined.includes('does not exist')
  ) {
    return true;
  }
  if (
    combined.includes('could not find the table') ||
    combined.includes('schema cache') ||
    combined.includes('not found')
  ) {
    return true;
  }
  return false;
}

function formatSupabaseHandoverError(err: unknown, fallback: string): Error {
  const { code, message, combined } = getErrorMeta(err);
  if (code === '42501' || combined.includes('row-level security') || combined.includes('permission denied')) {
    return new Error(`${fallback}: доступ ограничен политикой RLS в Supabase (${message})`);
  }
  if (code === '42703' || code === 'PGRST204') {
    return new Error(`${fallback}: несовпадение колонок таблиц передачи смены (${message})`);
  }
  return new Error(message ? `${fallback}: ${message}` : fallback);
}

function readLocalBundles(pointCode: string): ShiftHandoverBundle[] {
  try {
    const raw = localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${pointCode}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ShiftHandoverBundle[]) : [];
  } catch {
    return [];
  }
}

function writeLocalBundles(pointCode: string, bundles: ShiftHandoverBundle[]): void {
  try {
    localStorage.setItem(`${LOCAL_STORAGE_PREFIX}${pointCode}`, JSON.stringify(bundles));
  } catch {
    // Ignore storage quota errors
  }
}

function mapHandoverRow(row: HandoverRow): ShiftHandover {
  return {
    id: row.id,
    point_code: row.point_code,
    shift_date: String(row.shift_date || getTodayIsoDate()).slice(0, 10),
    from_employee: row.from_employee ?? '',
    to_employee: row.to_employee ?? '',
    cash_register_status: row.cash_register_status ?? '',
    keys_status: row.keys_status ?? '',
    general_notes: row.general_notes ?? '',
    is_acknowledged: Boolean(row.is_acknowledged),
    acknowledged_by: row.acknowledged_by ?? null,
    acknowledged_at: row.acknowledged_at ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapChecklistRow(row: ChecklistRow, fallbackOrder: number): ShiftHandoverChecklistItem {
  return {
    id: row.id,
    handover_id: row.handover_id,
    point_code: row.point_code,
    title: row.title,
    category: normalizeChecklistCategory(row.category ?? undefined),
    is_done: Boolean(row.is_done),
    comment: row.comment ?? '',
    sort_order: typeof row.sort_order === 'number' ? row.sort_order : fallbackOrder,
  };
}

function mapTaskRow(row: TaskRow): ShiftHandoverTask {
  return {
    id: row.id,
    handover_id: row.handover_id,
    point_code: row.point_code,
    title: row.title,
    priority: row.priority === 'важно' ? 'важно' : 'обычная',
    is_completed: Boolean(row.is_completed),
    completed_by: row.completed_by ?? null,
    created_at: row.created_at,
  };
}

function sortBundlesDescending(bundles: ShiftHandoverBundle[]): ShiftHandoverBundle[] {
  return [...bundles].sort((a, b) => {
    const dateCmp = b.handover.shift_date.localeCompare(a.handover.shift_date);
    if (dateCmp !== 0) return dateCmp;
    return b.handover.created_at.localeCompare(a.handover.created_at);
  });
}

function buildStarterBundle(
  pointCode: string,
  options?: {
    shiftDate?: string;
    fromEmployee?: string;
    toEmployee?: string;
  }
): ShiftHandoverBundle {
  const now = new Date().toISOString();
  const handoverId = createUuid();
  const shiftDate = options?.shiftDate || getTodayIsoDate();
  const template = getPointChecklistTemplate(pointCode);

  const handover: ShiftHandover = {
    id: handoverId,
    point_code: pointCode,
    shift_date: shiftDate,
    from_employee: (options?.fromEmployee || '').trim(),
    to_employee: (options?.toEmployee || '').trim(),
    cash_register_status: '',
    keys_status: '',
    general_notes: '',
    is_acknowledged: false,
    acknowledged_by: null,
    acknowledged_at: null,
    created_at: now,
    updated_at: now,
  };

  const checklist: ShiftHandoverChecklistItem[] = template.map((entry, idx) => ({
    id: createUuid(),
    handover_id: handoverId,
    point_code: pointCode,
    title: entry.title,
    category: entry.category,
    is_done: false,
    comment: '',
    sort_order: idx,
  }));

  return {
    handover,
    checklist,
    tasks: [],
  };
}

class HandoverRepository {
  async loadHandovers(
    pointCode: string,
    options?: { defaultFromEmployee?: string }
  ): Promise<{ bundles: ShiftHandoverBundle[]; storageMode: HandoverStorageMode }> {
    const code = normalizeHandoverPointCode(pointCode);
    if (!code) {
      throw new Error('Код точки (point_code) не указан.');
    }

    // Re-probe Supabase on load so creating SQL tables takes effect immediately
    useLocalFallback = false;

    const [handoversRes, checklistRes, tasksRes] = await Promise.all([
      supabase
        .from(TABLE_HANDOVERS)
        .select(
          'id, point_code, shift_date, from_employee, to_employee, cash_register_status, keys_status, general_notes, is_acknowledged, acknowledged_by, acknowledged_at, created_at, updated_at'
        )
        .eq('point_code', code)
        .order('shift_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from(TABLE_CHECKLIST)
        .select('id, handover_id, point_code, title, category, is_done, comment, sort_order')
        .eq('point_code', code)
        .order('sort_order', { ascending: true }),
      supabase
        .from(TABLE_TASKS)
        .select('id, handover_id, point_code, title, priority, is_completed, completed_by, created_at')
        .eq('point_code', code)
        .order('created_at', { ascending: true }),
    ]);

    const firstErr = handoversRes.error || checklistRes.error || tasksRes.error;
    if (firstErr) {
      if (isMissingHandoverTableError(firstErr)) {
        useLocalFallback = true;
        let local = readLocalBundles(code);
        if (local.length === 0) {
          const starter = buildStarterBundle(code, {
            fromEmployee: options?.defaultFromEmployee,
          });
          local = [starter];
          writeLocalBundles(code, local);
        }
        return {
          bundles: sortBundlesDescending(local),
          storageMode: 'local_fallback',
        };
      }
      throw formatSupabaseHandoverError(firstErr, 'Не удалось загрузить передачи смен');
    }

    const handoverRows = (handoversRes.data ?? []) as HandoverRow[];
    if (handoverRows.length === 0) {
      const created = await this.createHandover(code, {
        shiftDate: getTodayIsoDate(),
        fromEmployee: options?.defaultFromEmployee,
      });
      return {
        bundles: [created.bundle],
        storageMode: created.storageMode,
      };
    }

    const checklistByHandover = new Map<string, ShiftHandoverChecklistItem[]>();
    ((checklistRes.data ?? []) as ChecklistRow[]).forEach((row, idx) => {
      const list = checklistByHandover.get(row.handover_id) ?? [];
      list.push(mapChecklistRow(row, idx));
      checklistByHandover.set(row.handover_id, list);
    });

    const tasksByHandover = new Map<string, ShiftHandoverTask[]>();
    ((tasksRes.data ?? []) as TaskRow[]).forEach((row) => {
      const list = tasksByHandover.get(row.handover_id) ?? [];
      list.push(mapTaskRow(row));
      tasksByHandover.set(row.handover_id, list);
    });

    const bundles: ShiftHandoverBundle[] = handoverRows.map((row) => ({
      handover: mapHandoverRow(row),
      checklist: (checklistByHandover.get(row.id) ?? []).sort(
        (a, b) => a.sort_order - b.sort_order
      ),
      tasks: tasksByHandover.get(row.id) ?? [],
    }));

    return {
      bundles: sortBundlesDescending(bundles),
      storageMode: 'supabase',
    };
  }

  async createHandover(
    pointCode: string,
    options?: {
      shiftDate?: string;
      fromEmployee?: string;
      toEmployee?: string;
    }
  ): Promise<{ bundle: ShiftHandoverBundle; storageMode: HandoverStorageMode }> {
    const code = normalizeHandoverPointCode(pointCode);
    const starter = buildStarterBundle(code, options);

    if (useLocalFallback) {
      const local = readLocalBundles(code);
      const next = sortBundlesDescending([starter, ...local]);
      writeLocalBundles(code, next);
      return { bundle: starter, storageMode: 'local_fallback' };
    }

    const { error: hErr } = await supabase.from(TABLE_HANDOVERS).insert({
      id: starter.handover.id,
      point_code: code,
      shift_date: starter.handover.shift_date,
      from_employee: starter.handover.from_employee,
      to_employee: starter.handover.to_employee,
      cash_register_status: starter.handover.cash_register_status,
      keys_status: starter.handover.keys_status,
      general_notes: starter.handover.general_notes,
      is_acknowledged: false,
      acknowledged_by: null,
      acknowledged_at: null,
      created_at: starter.handover.created_at,
      updated_at: starter.handover.updated_at,
    });

    if (hErr) {
      if (isMissingHandoverTableError(hErr)) {
        useLocalFallback = true;
        const local = readLocalBundles(code);
        writeLocalBundles(code, sortBundlesDescending([starter, ...local]));
        return { bundle: starter, storageMode: 'local_fallback' };
      }
      throw formatSupabaseHandoverError(hErr, 'Не удалось создать запись передачи смены');
    }

    if (starter.checklist.length > 0) {
      const { error: cErr } = await supabase.from(TABLE_CHECKLIST).insert(
        starter.checklist.map((item) => ({
          id: item.id,
          handover_id: item.handover_id,
          point_code: code,
          title: item.title,
          category: item.category,
          is_done: item.is_done,
          comment: item.comment,
          sort_order: item.sort_order,
        }))
      );
      if (cErr) {
        throw formatSupabaseHandoverError(cErr, 'Не удалось создать чек-лист смены');
      }
    }

    return { bundle: starter, storageMode: 'supabase' };
  }

  async saveHandoverDetails(
    pointCode: string,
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
  ): Promise<{ updatedAt: string; storageMode: HandoverStorageMode }> {
    const code = normalizeHandoverPointCode(pointCode);
    const now = new Date().toISOString();

    if (useLocalFallback) {
      const local = readLocalBundles(code).map((b) =>
        b.handover.id === handoverId
          ? {
              ...b,
              handover: {
                ...b.handover,
                ...patch,
                updated_at: now,
              },
            }
          : b
      );
      writeLocalBundles(code, local);
      return { updatedAt: now, storageMode: 'local_fallback' };
    }

    const payload: Record<string, unknown> = { updated_at: now };
    if (patch.shift_date !== undefined) payload.shift_date = patch.shift_date;
    if (patch.from_employee !== undefined) payload.from_employee = patch.from_employee;
    if (patch.to_employee !== undefined) payload.to_employee = patch.to_employee;
    if (patch.cash_register_status !== undefined) {
      payload.cash_register_status = patch.cash_register_status;
    }
    if (patch.keys_status !== undefined) payload.keys_status = patch.keys_status;
    if (patch.general_notes !== undefined) payload.general_notes = patch.general_notes;

    const { error } = await supabase
      .from(TABLE_HANDOVERS)
      .update(payload)
      .eq('id', handoverId)
      .eq('point_code', code);

    if (error) {
      if (isMissingHandoverTableError(error)) {
        useLocalFallback = true;
        return this.saveHandoverDetails(code, handoverId, patch);
      }
      throw formatSupabaseHandoverError(error, 'Не удалось сохранить данные передачи смены');
    }

    return { updatedAt: now, storageMode: 'supabase' };
  }

  async acknowledgeHandover(
    pointCode: string,
    handoverId: string,
    acknowledgedBy: string
  ): Promise<{
    acknowledged_by: string;
    acknowledged_at: string;
    updated_at: string;
    storageMode: HandoverStorageMode;
  }> {
    const code = normalizeHandoverPointCode(pointCode);
    const now = new Date().toISOString();
    const cleanPerson = acknowledgedBy.trim() || 'Сменщик';

    if (useLocalFallback) {
      const local = readLocalBundles(code).map((b) =>
        b.handover.id === handoverId
          ? {
              ...b,
              handover: {
                ...b.handover,
                is_acknowledged: true,
                acknowledged_by: cleanPerson,
                acknowledged_at: now,
                updated_at: now,
              },
            }
          : b
      );
      writeLocalBundles(code, local);
      return {
        acknowledged_by: cleanPerson,
        acknowledged_at: now,
        updated_at: now,
        storageMode: 'local_fallback',
      };
    }

    const { error } = await supabase
      .from(TABLE_HANDOVERS)
      .update({
        is_acknowledged: true,
        acknowledged_by: cleanPerson,
        acknowledged_at: now,
        updated_at: now,
      })
      .eq('id', handoverId)
      .eq('point_code', code);

    if (error) {
      if (isMissingHandoverTableError(error)) {
        useLocalFallback = true;
        return this.acknowledgeHandover(code, handoverId, cleanPerson);
      }
      throw formatSupabaseHandoverError(error, 'Не удалось зафиксировать приём смены');
    }

    return {
      acknowledged_by: cleanPerson,
      acknowledged_at: now,
      updated_at: now,
      storageMode: 'supabase',
    };
  }

  async addChecklistItem(
    pointCode: string,
    handoverId: string,
    payload: { title: string; category: HandoverChecklistCategory; sortOrder: number }
  ): Promise<{ item: ShiftHandoverChecklistItem; storageMode: HandoverStorageMode }> {
    const code = normalizeHandoverPointCode(pointCode);
    const cleanTitle = payload.title.trim();
    const category = normalizeChecklistCategory(payload.category);

    const item: ShiftHandoverChecklistItem = {
      id: createUuid(),
      handover_id: handoverId,
      point_code: code,
      title: cleanTitle,
      category,
      is_done: false,
      comment: '',
      sort_order: payload.sortOrder,
    };

    if (useLocalFallback) {
      const local = readLocalBundles(code).map((b) =>
        b.handover.id === handoverId
          ? { ...b, checklist: [...b.checklist, item] }
          : b
      );
      writeLocalBundles(code, local);
      return { item, storageMode: 'local_fallback' };
    }

    const { error } = await supabase.from(TABLE_CHECKLIST).insert({
      id: item.id,
      handover_id: handoverId,
      point_code: code,
      title: item.title,
      category: item.category,
      is_done: false,
      comment: '',
      sort_order: item.sort_order,
    });

    if (error) {
      if (isMissingHandoverTableError(error)) {
        useLocalFallback = true;
        return this.addChecklistItem(code, handoverId, payload);
      }
      throw formatSupabaseHandoverError(error, 'Не удалось добавить пункт чек-листа');
    }

    return { item, storageMode: 'supabase' };
  }

  async updateChecklistItem(
    pointCode: string,
    itemId: string,
    patch: Partial<Pick<ShiftHandoverChecklistItem, 'is_done' | 'comment' | 'title' | 'category'>>
  ): Promise<{ storageMode: HandoverStorageMode }> {
    const code = normalizeHandoverPointCode(pointCode);

    if (useLocalFallback) {
      const local = readLocalBundles(code).map((b) => ({
        ...b,
        checklist: b.checklist.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
      }));
      writeLocalBundles(code, local);
      return { storageMode: 'local_fallback' };
    }

    const updatePayload: Record<string, unknown> = {};
    if (patch.is_done !== undefined) updatePayload.is_done = patch.is_done;
    if (patch.comment !== undefined) updatePayload.comment = patch.comment;
    if (patch.title !== undefined) updatePayload.title = patch.title;
    if (patch.category !== undefined) updatePayload.category = patch.category;

    const { error } = await supabase
      .from(TABLE_CHECKLIST)
      .update(updatePayload)
      .eq('id', itemId)
      .eq('point_code', code);

    if (error) {
      if (isMissingHandoverTableError(error)) {
        useLocalFallback = true;
        return this.updateChecklistItem(code, itemId, patch);
      }
      throw formatSupabaseHandoverError(error, 'Не удалось обновить пункт чек-листа');
    }

    return { storageMode: 'supabase' };
  }

  async deleteChecklistItem(
    pointCode: string,
    itemId: string
  ): Promise<{ storageMode: HandoverStorageMode }> {
    const code = normalizeHandoverPointCode(pointCode);

    if (useLocalFallback) {
      const local = readLocalBundles(code).map((b) => ({
        ...b,
        checklist: b.checklist.filter((it) => it.id !== itemId),
      }));
      writeLocalBundles(code, local);
      return { storageMode: 'local_fallback' };
    }

    const { error } = await supabase
      .from(TABLE_CHECKLIST)
      .delete()
      .eq('id', itemId)
      .eq('point_code', code);

    if (error) {
      if (isMissingHandoverTableError(error)) {
        useLocalFallback = true;
        return this.deleteChecklistItem(code, itemId);
      }
      throw formatSupabaseHandoverError(error, 'Не удалось удалить пункт чек-листа');
    }

    return { storageMode: 'supabase' };
  }

  async addTask(
    pointCode: string,
    handoverId: string,
    payload: { title: string; priority: HandoverTaskPriority }
  ): Promise<{ task: ShiftHandoverTask; storageMode: HandoverStorageMode }> {
    const code = normalizeHandoverPointCode(pointCode);
    const now = new Date().toISOString();
    const task: ShiftHandoverTask = {
      id: createUuid(),
      handover_id: handoverId,
      point_code: code,
      title: payload.title.trim(),
      priority: payload.priority === 'важно' ? 'важно' : 'обычная',
      is_completed: false,
      completed_by: null,
      created_at: now,
    };

    if (useLocalFallback) {
      const local = readLocalBundles(code).map((b) =>
        b.handover.id === handoverId ? { ...b, tasks: [...b.tasks, task] } : b
      );
      writeLocalBundles(code, local);
      return { task, storageMode: 'local_fallback' };
    }

    const { error } = await supabase.from(TABLE_TASKS).insert({
      id: task.id,
      handover_id: handoverId,
      point_code: code,
      title: task.title,
      priority: task.priority,
      is_completed: false,
      completed_by: null,
      created_at: now,
    });

    if (error) {
      if (isMissingHandoverTableError(error)) {
        useLocalFallback = true;
        return this.addTask(code, handoverId, payload);
      }
      throw formatSupabaseHandoverError(error, 'Не удалось добавить задачу сменщику');
    }

    return { task, storageMode: 'supabase' };
  }

  async carryOverTasks(
    pointCode: string,
    targetHandoverId: string,
    sourceTasks: Array<{ title: string; priority: HandoverTaskPriority }>
  ): Promise<{ tasks: ShiftHandoverTask[]; storageMode: HandoverStorageMode }> {
    const code = normalizeHandoverPointCode(pointCode);
    const now = new Date().toISOString();
    const created: ShiftHandoverTask[] = sourceTasks
      .filter((t) => t.title.trim())
      .map((t) => ({
        id: createUuid(),
        handover_id: targetHandoverId,
        point_code: code,
        title: t.title.trim(),
        priority: t.priority === 'важно' ? 'важно' : 'обычная',
        is_completed: false,
        completed_by: null,
        created_at: now,
      }));

    if (created.length === 0) {
      return { tasks: [], storageMode: useLocalFallback ? 'local_fallback' : 'supabase' };
    }

    if (useLocalFallback) {
      const local = readLocalBundles(code).map((b) =>
        b.handover.id === targetHandoverId
          ? { ...b, tasks: [...b.tasks, ...created] }
          : b
      );
      writeLocalBundles(code, local);
      return { tasks: created, storageMode: 'local_fallback' };
    }

    const { error } = await supabase.from(TABLE_TASKS).insert(
      created.map((t) => ({
        id: t.id,
        handover_id: t.handover_id,
        point_code: code,
        title: t.title,
        priority: t.priority,
        is_completed: false,
        completed_by: null,
        created_at: t.created_at,
      }))
    );

    if (error) {
      if (isMissingHandoverTableError(error)) {
        useLocalFallback = true;
        return this.carryOverTasks(code, targetHandoverId, sourceTasks);
      }
      throw formatSupabaseHandoverError(error, 'Не удалось перенести задачи с прошлой смены');
    }

    return { tasks: created, storageMode: 'supabase' };
  }

  async updateTask(
    pointCode: string,
    taskId: string,
    patch: Partial<Pick<ShiftHandoverTask, 'is_completed' | 'completed_by' | 'priority' | 'title'>>
  ): Promise<{ storageMode: HandoverStorageMode }> {
    const code = normalizeHandoverPointCode(pointCode);

    if (useLocalFallback) {
      const local = readLocalBundles(code).map((b) => ({
        ...b,
        tasks: b.tasks.map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
      }));
      writeLocalBundles(code, local);
      return { storageMode: 'local_fallback' };
    }

    const updatePayload: Record<string, unknown> = {};
    if (patch.is_completed !== undefined) updatePayload.is_completed = patch.is_completed;
    if (patch.completed_by !== undefined) updatePayload.completed_by = patch.completed_by;
    if (patch.priority !== undefined) updatePayload.priority = patch.priority;
    if (patch.title !== undefined) updatePayload.title = patch.title;

    const { error } = await supabase
      .from(TABLE_TASKS)
      .update(updatePayload)
      .eq('id', taskId)
      .eq('point_code', code);

    if (error) {
      if (isMissingHandoverTableError(error)) {
        useLocalFallback = true;
        return this.updateTask(code, taskId, patch);
      }
      throw formatSupabaseHandoverError(error, 'Не удалось обновить задачу');
    }

    return { storageMode: 'supabase' };
  }

  async deleteTask(
    pointCode: string,
    taskId: string
  ): Promise<{ storageMode: HandoverStorageMode }> {
    const code = normalizeHandoverPointCode(pointCode);

    if (useLocalFallback) {
      const local = readLocalBundles(code).map((b) => ({
        ...b,
        tasks: b.tasks.filter((t) => t.id !== taskId),
      }));
      writeLocalBundles(code, local);
      return { storageMode: 'local_fallback' };
    }

    const { error } = await supabase
      .from(TABLE_TASKS)
      .delete()
      .eq('id', taskId)
      .eq('point_code', code);

    if (error) {
      if (isMissingHandoverTableError(error)) {
        useLocalFallback = true;
        return this.deleteTask(code, taskId);
      }
      throw formatSupabaseHandoverError(error, 'Не удалось удалить задачу');
    }

    return { storageMode: 'supabase' };
  }

  async deleteHandover(
    pointCode: string,
    handoverId: string
  ): Promise<{ storageMode: HandoverStorageMode }> {
    const code = normalizeHandoverPointCode(pointCode);

    if (useLocalFallback) {
      const local = readLocalBundles(code).filter((b) => b.handover.id !== handoverId);
      writeLocalBundles(code, local);
      return { storageMode: 'local_fallback' };
    }

    // Delete children explicitly as well as relying on ON DELETE CASCADE
    await supabase
      .from(TABLE_CHECKLIST)
      .delete()
      .eq('handover_id', handoverId)
      .eq('point_code', code);
    await supabase
      .from(TABLE_TASKS)
      .delete()
      .eq('handover_id', handoverId)
      .eq('point_code', code);

    const { error } = await supabase
      .from(TABLE_HANDOVERS)
      .delete()
      .eq('id', handoverId)
      .eq('point_code', code);

    if (error) {
      if (isMissingHandoverTableError(error)) {
        useLocalFallback = true;
        return this.deleteHandover(code, handoverId);
      }
      throw formatSupabaseHandoverError(error, 'Не удалось удалить смену');
    }

    return { storageMode: 'supabase' };
  }
}

export const handoverRepository = new HandoverRepository();
