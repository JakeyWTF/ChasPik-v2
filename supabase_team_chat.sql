-- Таблица модуля «Командный мини-чат» для проекта «ЧасПик» (Supabase / PostgreSQL)
-- Привязка ко всем сообщениям идёт по point_code активной точки пользователя.

CREATE TABLE IF NOT EXISTS public.team_chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  point_code TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  sender_role TEXT,
  tag TEXT NOT NULL DEFAULT 'обычное' CHECK (tag IN ('обычное', 'важно', 'стоп', 'поломка')),
  text TEXT NOT NULL DEFAULT '',
  attachment_type TEXT CHECK (attachment_type IN ('ttk', 'revision', 'handover', 'booking')),
  attachment_data JSONB,
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  reactions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Индексы по point_code, дате создания и закрепам
CREATE INDEX IF NOT EXISTS idx_team_chat_messages_point_created
  ON public.team_chat_messages (point_code, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_team_chat_messages_point_pinned
  ON public.team_chat_messages (point_code, is_pinned, created_at DESC)
  WHERE is_pinned = TRUE;

-- Совместимый с текущим клиентом «ЧасПик» режим доступа (anon-ключ приложения).
-- По умолчанию RLS отключён по паттерну проекта; при необходимости можно включить политики ниже.
ALTER TABLE public.team_chat_messages DISABLE ROW LEVEL SECURITY;

-- Включение таблицы в публикацию Supabase Realtime (безопасно, если публикация уже существует)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'team_chat_messages'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.team_chat_messages;
    END IF;
  END IF;
END
$$;

-- Если требуется включить RLS вместо DISABLE:
-- ALTER TABLE public.team_chat_messages ENABLE ROW LEVEL SECURITY;
-- DROP POLICY IF EXISTS "team_chat_messages_all" ON public.team_chat_messages;
-- CREATE POLICY "team_chat_messages_all" ON public.team_chat_messages FOR ALL USING (true) WITH CHECK (true);
