import { createUuid } from '../data/revisionDefaults';
import { supabase } from '../lib/supabase';
import type { TtkCardItem } from '../types';
import type {
  SendTeamChatMessagePayload,
  TeamChatAttachmentData,
  TeamChatAttachmentType,
  TeamChatMessage,
  TeamChatReactions,
  TeamChatStorageMode,
  TeamChatTag,
} from '../types/teamChat';
import { fetchTtkCardsFromSupabase } from './supabaseService';

const TABLE_TEAM_CHAT = 'team_chat_messages';
const LOCAL_STORAGE_PREFIX = 'chaspik_team_chat_local_v1_';
const TTK_CACHE_PREFIX = 'chaspik_ttk_cards_';
const TTK_DELETED_PREFIX = 'chaspik_ttk_deleted_';

const TEAM_CHAT_SELECT =
  'id, point_code, sender_name, sender_role, tag, text, attachment_type, attachment_data, is_pinned, reactions, created_at';

interface TeamChatRow {
  id: string;
  point_code: string;
  sender_name: string;
  sender_role: string | null;
  tag: string | null;
  text: string | null;
  attachment_type: string | null;
  attachment_data: unknown;
  is_pinned: boolean | null;
  reactions: unknown;
  created_at: string;
}

let useLocalFallback = false;

export function normalizeChatPointCode(pointCode: string): string {
  return String(pointCode || '')
    .trim()
    .toUpperCase();
}

function normalizeTag(raw: unknown): TeamChatTag {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'важно' || val === 'стоп' || val === 'поломка') {
    return val;
  }
  return 'обычное';
}

function normalizeAttachmentType(raw: unknown): TeamChatAttachmentType | null {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'ttk' || val === 'revision' || val === 'handover' || val === 'booking') {
    return val;
  }
  return null;
}

function normalizeReactions(raw: unknown): TeamChatReactions {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ack: [] };
  }
  const obj = raw as Record<string, unknown>;
  const ackRaw = Array.isArray(obj.ack) ? obj.ack : [];
  const ack = Array.from(
    new Set(
      ackRaw
        .map((v) => String(v || '').trim())
        .filter(Boolean)
    )
  );
  return { ack };
}

function mapRowToMessage(row: TeamChatRow): TeamChatMessage {
  const attachmentType = normalizeAttachmentType(row.attachment_type);
  const attachmentData =
    attachmentType && row.attachment_data && typeof row.attachment_data === 'object'
      ? (row.attachment_data as TeamChatAttachmentData)
      : null;

  return {
    id: row.id,
    point_code: normalizeChatPointCode(row.point_code),
    sender_name: String(row.sender_name || 'Сотрудник').trim() || 'Сотрудник',
    sender_role: row.sender_role ? String(row.sender_role).trim() : null,
    tag: normalizeTag(row.tag),
    text: String(row.text || ''),
    attachment_type: attachmentType,
    attachment_data: attachmentData,
    is_pinned: Boolean(row.is_pinned),
    reactions: normalizeReactions(row.reactions),
    created_at: row.created_at || new Date().toISOString(),
  };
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

function isMissingChatTableError(err: unknown): boolean {
  const { code, combined } = getErrorMeta(err);
  if (code === '42P01' || code === 'PGRST205') return true;
  if (combined.includes('relation') && combined.includes('does not exist')) {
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

function formatChatSupabaseError(err: unknown, fallbackMessage: string): Error {
  const { message } = getErrorMeta(err);
  return new Error(message || fallbackMessage);
}

function readLocalMessages(pointCode: string): TeamChatMessage[] {
  if (typeof window === 'undefined') return [];
  const code = normalizeChatPointCode(pointCode);
  if (!code) return [];
  try {
    const raw = window.localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${code}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => mapRowToMessage(item as TeamChatRow))
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  } catch {
    return [];
  }
}

function writeLocalMessages(pointCode: string, messages: TeamChatMessage[]): void {
  if (typeof window === 'undefined') return;
  const code = normalizeChatPointCode(pointCode);
  if (!code) return;
  const trimmed = [...messages]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .slice(-200);
  window.localStorage.setItem(`${LOCAL_STORAGE_PREFIX}${code}`, JSON.stringify(trimmed));
}

const FALLBACK_TTK_SAMPLES: TtkCardItem[] = [
  {
    id: 'ttk-strawberry-syrup',
    title: 'Клубничный сироп',
    category: 'prep',
    yieldLabel: '1 000 мл',
    source: 'ai',
    ingredients: [
      { name: 'Клубника пюре', amount: '500 г' },
      { name: 'Сахар', amount: '500 г' },
      { name: 'Вода', amount: '300 мл' },
    ],
    steps: [],
  },
  {
    id: 'ttk-passionfruit-lemonade',
    title: 'Лимонад Маракуйя',
    category: 'drinks',
    yieldLabel: '400 мл',
    source: 'ai',
    ingredients: [
      { name: 'Пюре маракуйя', amount: '40 г' },
      { name: 'Сахарный сироп', amount: '20 мл' },
      { name: 'Лимонный фреш', amount: '20 мл' },
      { name: 'Газированная вода', amount: '180 мл' },
      { name: 'Лёд кубик', amount: '140 г' },
    ],
    steps: [],
  },
  {
    id: 'ttk-signature-burger',
    title: 'Фирменный бургер',
    category: 'dishes',
    yieldLabel: '350 г',
    source: 'manual',
    ingredients: [
      { name: 'Булочка бриошь', amount: '70 г' },
      { name: 'Котлета говяжья', amount: '150 г' },
      { name: 'Сыр чеддер', amount: '30 г' },
    ],
    steps: [],
  },
  {
    id: 'ttk-caesar-sauce',
    title: 'Соус Цезарь',
    category: 'prep',
    yieldLabel: '500 г',
    source: 'manual',
    ingredients: [
      { name: 'Майонез базовый', amount: '320 г' },
      { name: 'Сыр Пармезан тёртый', amount: '70 г' },
    ],
    steps: [],
  },
];

export async function loadPointTtkQuickList(
  pointCode: string,
  activePointId?: string
): Promise<TtkCardItem[]> {
  const slug = String(pointCode || activePointId || 'default')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_');

  let localCards: TtkCardItem[] = [];
  let deletedIds = new Set<string>();

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(`${TTK_CACHE_PREFIX}${slug}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          localCards = parsed.filter((c) => c && typeof c.id === 'string' && typeof c.title === 'string');
        }
      }
    } catch {
      localCards = [];
    }
    try {
      const rawDel = window.localStorage.getItem(`${TTK_DELETED_PREFIX}${slug}`);
      if (rawDel) {
        const parsedDel = JSON.parse(rawDel);
        if (Array.isArray(parsedDel)) {
          deletedIds = new Set(parsedDel.map(String));
        }
      }
    } catch {
      deletedIds = new Set();
    }
  }

  let remoteCards: TtkCardItem[] = [];
  try {
    const res = await fetchTtkCardsFromSupabase(activePointId || pointCode || 'default');
    remoteCards = res.cards;
    for (const delId of res.deletedDemoIds) {
      deletedIds.add(delId);
    }
  } catch {
    remoteCards = [];
  }

  const byId = new Map<string, TtkCardItem>();
  for (const card of [...remoteCards, ...localCards, ...FALLBACK_TTK_SAMPLES]) {
    if (!deletedIds.has(card.id) && !byId.has(card.id)) {
      byId.set(card.id, card);
    }
  }
  return Array.from(byId.values());
}

export const teamChatRepository = {
  isUsingLocalFallback(): boolean {
    return useLocalFallback;
  },

  async loadMessages(
    pointCode: string
  ): Promise<{ messages: TeamChatMessage[]; storageMode: TeamChatStorageMode }> {
    const code = normalizeChatPointCode(pointCode);
    if (!code) {
      return { messages: [], storageMode: useLocalFallback ? 'local_fallback' : 'supabase' };
    }

    if (useLocalFallback) {
      return {
        messages: readLocalMessages(code),
        storageMode: 'local_fallback',
      };
    }

    const { data, error } = await supabase
      .from(TABLE_TEAM_CHAT)
      .select(TEAM_CHAT_SELECT)
      .eq('point_code', code)
      .order('created_at', { ascending: false })
      .limit(150);

    if (error) {
      if (isMissingChatTableError(error)) {
        useLocalFallback = true;
        return {
          messages: readLocalMessages(code),
          storageMode: 'local_fallback',
        };
      }
      throw formatChatSupabaseError(error, 'Не удалось загрузить сообщения чата');
    }

    const rows = ((data as TeamChatRow[] | null) ?? [])
      .map(mapRowToMessage)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));

    return {
      messages: rows,
      storageMode: 'supabase',
    };
  },

  async sendMessage(
    pointCode: string,
    payload: SendTeamChatMessagePayload
  ): Promise<{ message: TeamChatMessage; storageMode: TeamChatStorageMode }> {
    const code = normalizeChatPointCode(pointCode);
    if (!code) {
      throw new Error('Не указан код активной точки');
    }

    const now = new Date().toISOString();
    const shouldPin = Boolean(payload.isPinned);

    const message: TeamChatMessage = {
      id: createUuid(),
      point_code: code,
      sender_name: payload.senderName.trim() || 'Сотрудник',
      sender_role: payload.senderRole ? payload.senderRole.trim() : null,
      tag: normalizeTag(payload.tag),
      text: payload.text.trim(),
      attachment_type: payload.attachmentType ?? null,
      attachment_data: payload.attachmentData ?? null,
      is_pinned: shouldPin,
      reactions: { ack: [] },
      created_at: now,
    };

    if (useLocalFallback) {
      let existing = readLocalMessages(code);
      if (shouldPin) {
        existing = existing.map((m) => (m.is_pinned ? { ...m, is_pinned: false } : m));
      }
      writeLocalMessages(code, [...existing, message]);
      return { message, storageMode: 'local_fallback' };
    }

    if (shouldPin) {
      const { error: unpinErr } = await supabase
        .from(TABLE_TEAM_CHAT)
        .update({ is_pinned: false })
        .eq('point_code', code)
        .eq('is_pinned', true);

      if (unpinErr && isMissingChatTableError(unpinErr)) {
        useLocalFallback = true;
        return this.sendMessage(code, payload);
      }
    }

    const { data, error } = await supabase
      .from(TABLE_TEAM_CHAT)
      .insert({
        id: message.id,
        point_code: code,
        sender_name: message.sender_name,
        sender_role: message.sender_role,
        tag: message.tag,
        text: message.text,
        attachment_type: message.attachment_type,
        attachment_data: message.attachment_data,
        is_pinned: message.is_pinned,
        reactions: message.reactions,
        created_at: message.created_at,
      })
      .select(TEAM_CHAT_SELECT)
      .single();

    if (error) {
      if (isMissingChatTableError(error)) {
        useLocalFallback = true;
        return this.sendMessage(code, payload);
      }
      throw formatChatSupabaseError(error, 'Не удалось отправить сообщение');
    }

    return {
      message: data ? mapRowToMessage(data as TeamChatRow) : message,
      storageMode: 'supabase',
    };
  },

  async togglePinMessage(
    pointCode: string,
    messageId: string,
    nextPinned: boolean
  ): Promise<{ storageMode: TeamChatStorageMode }> {
    const code = normalizeChatPointCode(pointCode);

    if (useLocalFallback) {
      const updated = readLocalMessages(code).map((m) => {
        if (m.id === messageId) return { ...m, is_pinned: nextPinned };
        if (nextPinned && m.is_pinned) return { ...m, is_pinned: false };
        return m;
      });
      writeLocalMessages(code, updated);
      return { storageMode: 'local_fallback' };
    }

    if (nextPinned) {
      const { error: unpinErr } = await supabase
        .from(TABLE_TEAM_CHAT)
        .update({ is_pinned: false })
        .eq('point_code', code)
        .eq('is_pinned', true)
        .neq('id', messageId);

      if (unpinErr) {
        if (isMissingChatTableError(unpinErr)) {
          useLocalFallback = true;
          return this.togglePinMessage(code, messageId, nextPinned);
        }
        throw formatChatSupabaseError(unpinErr, 'Не удалось обновить закреп чата');
      }
    }

    const { error } = await supabase
      .from(TABLE_TEAM_CHAT)
      .update({ is_pinned: nextPinned })
      .eq('id', messageId)
      .eq('point_code', code);

    if (error) {
      if (isMissingChatTableError(error)) {
        useLocalFallback = true;
        return this.togglePinMessage(code, messageId, nextPinned);
      }
      throw formatChatSupabaseError(error, 'Не удалось изменить закреп сообщения');
    }

    return { storageMode: 'supabase' };
  },

  async toggleAckReaction(
    pointCode: string,
    messageId: string,
    actorName: string,
    fallbackReactions?: TeamChatReactions
  ): Promise<{ reactions: TeamChatReactions; storageMode: TeamChatStorageMode }> {
    const code = normalizeChatPointCode(pointCode);
    const cleanActor = actorName.trim() || 'Сотрудник';

    const computeNext = (curr: TeamChatReactions): TeamChatReactions => {
      const currentAck = Array.isArray(curr.ack) ? curr.ack : [];
      const hasActor = currentAck.some((name) => name.toLowerCase() === cleanActor.toLowerCase());
      const nextAck = hasActor
        ? currentAck.filter((name) => name.toLowerCase() !== cleanActor.toLowerCase())
        : [...currentAck, cleanActor];
      return { ...curr, ack: nextAck };
    };

    if (useLocalFallback) {
      let resultReactions = computeNext(fallbackReactions || { ack: [] });
      const updated = readLocalMessages(code).map((m) => {
        if (m.id !== messageId) return m;
        resultReactions = computeNext(m.reactions);
        return { ...m, reactions: resultReactions };
      });
      writeLocalMessages(code, updated);
      return { reactions: resultReactions, storageMode: 'local_fallback' };
    }

    // Fetch latest reactions to minimize race conflicts on concurrent taps
    const { data: latestRow, error: fetchErr } = await supabase
      .from(TABLE_TEAM_CHAT)
      .select('id, reactions')
      .eq('id', messageId)
      .eq('point_code', code)
      .maybeSingle();

    if (fetchErr) {
      if (isMissingChatTableError(fetchErr)) {
        useLocalFallback = true;
        return this.toggleAckReaction(code, messageId, cleanActor, fallbackReactions);
      }
      throw formatChatSupabaseError(fetchErr, 'Не удалось обновить реакцию');
    }

    const latestReactions = latestRow
      ? normalizeReactions((latestRow as { reactions: unknown }).reactions)
      : normalizeReactions(fallbackReactions);
    const nextReactions = computeNext(latestReactions);

    const { error: updateErr } = await supabase
      .from(TABLE_TEAM_CHAT)
      .update({ reactions: nextReactions })
      .eq('id', messageId)
      .eq('point_code', code);

    if (updateErr) {
      if (isMissingChatTableError(updateErr)) {
        useLocalFallback = true;
        return this.toggleAckReaction(code, messageId, cleanActor, fallbackReactions);
      }
      throw formatChatSupabaseError(updateErr, 'Не удалось сохранить отметку «Принято»');
    }

    return { reactions: nextReactions, storageMode: 'supabase' };
  },

  async deleteMessage(
    pointCode: string,
    messageId: string
  ): Promise<{ storageMode: TeamChatStorageMode }> {
    const code = normalizeChatPointCode(pointCode);

    if (useLocalFallback) {
      const updated = readLocalMessages(code).filter((m) => m.id !== messageId);
      writeLocalMessages(code, updated);
      return { storageMode: 'local_fallback' };
    }

    const { error } = await supabase
      .from(TABLE_TEAM_CHAT)
      .delete()
      .eq('id', messageId)
      .eq('point_code', code);

    if (error) {
      if (isMissingChatTableError(error)) {
        useLocalFallback = true;
        return this.deleteMessage(code, messageId);
      }
      throw formatChatSupabaseError(error, 'Не удалось удалить сообщение');
    }

    return { storageMode: 'supabase' };
  },

  subscribeToPointMessages(
    pointCode: string,
    onEvent: (event: {
      eventType: 'INSERT' | 'UPDATE' | 'DELETE';
      newMessage: TeamChatMessage | null;
      oldId: string | null;
    }) => void
  ): () => void {
    const code = normalizeChatPointCode(pointCode);
    if (!code || useLocalFallback) {
      return () => undefined;
    }

    const channel = supabase
      .channel(`team-chat-${code}-${Math.random().toString(36).slice(2, 7)}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: TABLE_TEAM_CHAT,
          filter: `point_code=eq.${code}`,
        },
        (payload) => {
          const eventType = payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE';
          const newRow = payload.new as TeamChatRow | undefined;
          const oldRow = payload.old as { id?: string } | undefined;
          const newMessage =
            newRow && typeof newRow.id === 'string' ? mapRowToMessage(newRow) : null;
          const oldId = oldRow?.id ? String(oldRow.id) : null;
          onEvent({ eventType, newMessage, oldId });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  },
};
