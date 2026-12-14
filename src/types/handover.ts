export type HandoverChecklistCategory =
  | 'касса'
  | 'ключи'
  | 'зал/бар/кухня'
  | 'безопасность';

export const HANDOVER_CHECKLIST_CATEGORIES: readonly {
  id: HandoverChecklistCategory;
  label: string;
}[] = [
  { id: 'касса', label: 'Касса' },
  { id: 'ключи', label: 'Ключи' },
  { id: 'зал/бар/кухня', label: 'Зал / Бар / Кухня' },
  { id: 'безопасность', label: 'Безопасность' },
] as const;

export type HandoverTaskPriority = 'обычная' | 'важно';

export interface ShiftHandover {
  id: string;
  point_code: string;
  shift_date: string; // YYYY-MM-DD
  from_employee: string;
  to_employee: string;
  cash_register_status: string;
  keys_status: string;
  general_notes: string;
  is_acknowledged: boolean;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ShiftHandoverChecklistItem {
  id: string;
  handover_id: string;
  point_code: string;
  title: string;
  category: HandoverChecklistCategory | string;
  is_done: boolean;
  comment: string;
  sort_order: number;
}

export interface ShiftHandoverTask {
  id: string;
  handover_id: string;
  point_code: string;
  title: string;
  priority: HandoverTaskPriority;
  is_completed: boolean;
  completed_by: string | null;
  created_at: string;
}

export interface ShiftHandoverBundle {
  handover: ShiftHandover;
  checklist: ShiftHandoverChecklistItem[];
  tasks: ShiftHandoverTask[];
}

export interface HandoverChecklistTemplateItem {
  title: string;
  category: HandoverChecklistCategory;
}

export type HandoverStorageMode = 'supabase' | 'local_fallback';
