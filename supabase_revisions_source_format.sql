-- Добавление формата исходного бланка, метаданных формы, кодов, штрихкодов и порядка строк в таблицы ревизий Supabase
ALTER TABLE public.revisions
  ADD COLUMN IF NOT EXISTS source_format TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS blank_meta JSONB;

ALTER TABLE public.revision_items
  ADD COLUMN IF NOT EXISTS code TEXT,
  ADD COLUMN IF NOT EXISTS barcode TEXT,
  ADD COLUMN IF NOT EXISTS sort_order INTEGER;
