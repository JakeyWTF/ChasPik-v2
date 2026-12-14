export const UNIT_OPTIONS = ['шт', 'л', 'мл', 'кг', 'г', 'бут', 'уп'] as const;
export type UnitType = (typeof UNIT_OPTIONS)[number];

export type RevisionSourceFormat = 'pdf' | 'excel' | 'photo' | 'manual';

export interface RevisionBlankMeta {
  layout: 'inventory_blank' | 'standard';
  docTitle?: string;
  organization?: string;
  warehouse?: string;
  docDate?: string;
  hasCodeColumn?: boolean;
  hasBarcodeColumn?: boolean;
  hasNotesColumn?: boolean;
}

export interface Revision {
  id: string;
  point_code?: string;
  title: string;
  revision_date: string; // ISO YYYY-MM-DD
  venue_name: string;
  source_format?: RevisionSourceFormat;
  blank_meta?: RevisionBlankMeta;
  created_by?: string | null;
  saved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface StorageZone {
  id: string;
  revision_id: string;
  point_code?: string;
  name: string;
  sort_order: number;
  is_default_fallback?: boolean;
  created_at: string;
}

export interface InventoryItem {
  id: string;
  revision_id: string;
  zone_id: string;
  point_code?: string;
  name: string;
  code?: string;
  barcode?: string;
  unit: UnitType;
  actual_qty: number | null;
  sort_order: number;
  updated_at: string;
}

export interface RevisionBundle {
  revision: Revision;
  zones: StorageZone[];
  items: InventoryItem[];
}

export interface ParsedImportItem {
  tempId: string;
  name: string;
  code?: string;
  barcode?: string;
  unit: UnitType;
  zoneName?: string;
  actualQty?: number;
  selected: boolean;
}

export type ExportScope = 'all' | 'current_zone';
export type ExportFormat = 'xlsx' | 'pdf';

export const STEP_PRESETS = [0.1, 0.5, 1, 5, 10] as const;
export type StepIncrement = number;

export type ZoneFilterSelection = 'all' | 'empty' | string;
