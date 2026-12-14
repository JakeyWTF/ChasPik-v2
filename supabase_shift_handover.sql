-- Таблицы модуля «Передача смены» для проекта «ЧасПик» (Supabase / PostgreSQL)
-- Привязка ко всем записям идёт по point_code активной точки пользователя.

CREATE TABLE IF NOT EXISTS public.shift_handovers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  point_code TEXT NOT NULL,
  shift_date DATE NOT NULL DEFAULT CURRENT_DATE,
  from_employee TEXT NOT NULL DEFAULT '',
  to_employee TEXT NOT NULL DEFAULT '',
  cash_register_status TEXT NOT NULL DEFAULT '',
  keys_status TEXT NOT NULL DEFAULT '',
  general_notes TEXT NOT NULL DEFAULT '',
  is_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  acknowledged_by TEXT,
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.shift_handover_checklist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  handover_id UUID NOT NULL REFERENCES public.shift_handovers(id) ON DELETE CASCADE,
  point_code TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'зал/бар/кухня',
  is_done BOOLEAN NOT NULL DEFAULT FALSE,
  comment TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.shift_handover_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  handover_id UUID NOT NULL REFERENCES public.shift_handovers(id) ON DELETE CASCADE,
  point_code TEXT NOT NULL,
  title TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'обычная' CHECK (priority IN ('обычная', 'важно')),
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Индексы по point_code и внешним ключам
CREATE INDEX IF NOT EXISTS idx_shift_handovers_point_date
  ON public.shift_handovers (point_code, shift_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_shift_handover_checklist_handover
  ON public.shift_handover_checklist (handover_id, sort_order ASC);

CREATE INDEX IF NOT EXISTS idx_shift_handover_checklist_point
  ON public.shift_handover_checklist (point_code);

CREATE INDEX IF NOT EXISTS idx_shift_handover_tasks_handover
  ON public.shift_handover_tasks (handover_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_shift_handover_tasks_point
  ON public.shift_handover_tasks (point_code);

-- Совместимый с текущим клиентом «ЧасПик» режим доступа (anon-ключ приложения).
-- По умолчанию RLS отключён по паттерну проекта; при необходимости можно включить политики ниже.
ALTER TABLE public.shift_handovers DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.shift_handover_checklist DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.shift_handover_tasks DISABLE ROW LEVEL SECURITY;

-- Если требуется включить RLS вместо DISABLE:
-- ALTER TABLE public.shift_handovers ENABLE ROW LEVEL SECURITY;
-- DROP POLICY IF EXISTS "shift_handovers_all" ON public.shift_handovers;
-- CREATE POLICY "shift_handovers_all" ON public.shift_handovers FOR ALL USING (true) WITH CHECK (true);
--
-- ALTER TABLE public.shift_handover_checklist ENABLE ROW LEVEL SECURITY;
-- DROP POLICY IF EXISTS "shift_handover_checklist_all" ON public.shift_handover_checklist;
-- CREATE POLICY "shift_handover_checklist_all" ON public.shift_handover_checklist FOR ALL USING (true) WITH CHECK (true);
--
-- ALTER TABLE public.shift_handover_tasks ENABLE ROW LEVEL SECURITY;
-- DROP POLICY IF EXISTS "shift_handover_tasks_all" ON public.shift_handover_tasks;
-- CREATE POLICY "shift_handover_tasks_all" ON public.shift_handover_tasks FOR ALL USING (true) WITH CHECK (true);
