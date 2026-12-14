import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  CalendarCheck2,
  Loader2,
  MessageSquare,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Send,
  Store,
  Wrench,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatDateRu } from '../../data/revisionDefaults';
import { triggerHaptic } from '../../lib/telegram';
import { handoverRepository } from '../../services/handoverService';
import { normalizeChatPointCode, teamChatRepository } from '../../services/teamChatService';
import {
  getOrInitSectionLastSeen,
  isSameActorName,
  markSectionSeen,
} from '../../services/unreadIndicatorsService';
import type { User } from '../../types';
import type {
  BookingAttachmentData,
  TeamChatAttachmentData,
  TeamChatAttachmentType,
  TeamChatFilter,
  TeamChatMessage,
  TeamChatStorageMode,
  TeamChatTag,
} from '../../types/teamChat';
import { TeamChatAttachmentPickerModal } from './TeamChatAttachmentPickerModal';
import { TeamChatMessageCard } from './TeamChatMessageCard';

interface TeamChatModuleProps {
  currentUser: User | null;
  pointCode?: string;
  onBack: () => void;
  onNavigateToTtk: (ttkId?: string) => void;
  onNavigateToRevision: (revisionId?: string) => void;
  onNavigateToHandover: (handoverId?: string) => void;
  onNavigateToBooking: (date?: string, bookingId?: string) => void;
}

const TAG_OPTIONS: Array<{
  id: TeamChatTag;
  label: string;
  activeClass: string;
}> = [
  {
    id: 'обычное',
    label: 'Обычное',
    activeClass:
      'bg-gray-900 dark:bg-[#F0F6FC] text-white dark:text-[#0D1117] border-gray-900 dark:border-[#F0F6FC]',
  },
  {
    id: 'важно',
    label: 'Важно',
    activeClass: 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/50',
  },
  {
    id: 'стоп',
    label: 'Стоп',
    activeClass: 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/50',
  },
  {
    id: 'поломка',
    label: 'Поломка',
    activeClass: 'bg-orange-500/20 text-orange-700 dark:text-orange-300 border-orange-500/50',
  },
];

function getAttachmentDraftTitle(data: TeamChatAttachmentData): string {
  if (data.kind === 'ttk') return `ТТК: ${data.title}`;
  if (data.kind === 'revision') return `Ревизия: ${data.title}`;
  if (data.kind === 'handover') return `Передача смены (${data.shiftDate})`;
  return `Бронь: ${data.guestName} (${data.bookingDate} ${data.startTime})`;
}

export const TeamChatModule: React.FC<TeamChatModuleProps> = ({
  currentUser,
  pointCode,
  onBack,
  onNavigateToTtk,
  onNavigateToRevision,
  onNavigateToHandover,
  onNavigateToBooking,
}) => {
  const resolvedPointCode = normalizeChatPointCode(
    pointCode ||
      (currentUser as (User & { point_code?: string }) | null)?.point_code ||
      currentUser?.workplace_code ||
      currentUser?.raw_point_code ||
      ''
  );

  const activePointId = String(
    currentUser?.workplace_id || resolvedPointCode || 'default'
  );

  const pointBadgeLabel =
    currentUser?.workplace_name &&
    resolvedPointCode &&
    currentUser.workplace_name !== resolvedPointCode
      ? `${currentUser.workplace_name} (${resolvedPointCode})`
      : currentUser?.workplace_name || resolvedPointCode;

  const actorName = (currentUser?.name || currentUser?.username || 'Сотрудник').trim();
  const actorRole = (currentUser?.role_title || '').trim() || null;

  const [messages, setMessages] = useState<TeamChatMessage[]>([]);
  const [storageMode, setStorageMode] = useState<TeamChatStorageMode>('supabase');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [activeFilter, setActiveFilter] = useState<TeamChatFilter>('all');
  const [draftText, setDraftText] = useState('');
  const [draftTag, setDraftTag] = useState<TeamChatTag>('обычное');
  const [draftPin, setDraftPin] = useState(false);
  const [draftAttachmentType, setDraftAttachmentType] =
    useState<TeamChatAttachmentType | null>(null);
  const [draftAttachmentData, setDraftAttachmentData] =
    useState<TeamChatAttachmentData | null>(null);
  const [isSending, setIsSending] = useState(false);

  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [inspectedAdHocBooking, setInspectedAdHocBooking] =
    useState<BookingAttachmentData | null>(null);

  const feedContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldScrollToBottomRef = useRef(true);
  const entrySeenMsRef = useRef<number>(0);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(t);
  }, [toastMessage]);

  const scrollToBottom = useCallback(() => {
    const el = feedContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  const loadFeed = useCallback(
    async (manual = false) => {
      if (!resolvedPointCode) {
        setLoadError('Не удалось определить код точки. Выберите точку в профиле.');
        setIsLoading(false);
        return;
      }
      if (manual) setIsRefreshing(true);
      else setIsLoading((prev) => (messages.length === 0 ? true : prev));
      setLoadError(null);

      try {
        const res = await teamChatRepository.loadMessages(resolvedPointCode);
        setMessages(res.messages);
        setStorageMode(res.storageMode);
      } catch (err) {
        console.error('Failed to load team chat messages:', err);
        setLoadError(
          err instanceof Error ? err.message : 'Не удалось загрузить командный чат.'
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [resolvedPointCode, messages.length]
  );

  useEffect(() => {
    if (resolvedPointCode) {
      const prevSeenIso = getOrInitSectionLastSeen(resolvedPointCode, 'chat');
      entrySeenMsRef.current = Date.parse(prevSeenIso) || 0;
      markSectionSeen(resolvedPointCode, 'chat');
    }
    shouldScrollToBottomRef.current = true;
    void loadFeed(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedPointCode]);

  useEffect(() => {
    if (shouldScrollToBottomRef.current) {
      shouldScrollToBottomRef.current = false;
      requestAnimationFrame(scrollToBottom);
    }
  }, [messages, scrollToBottom]);

  // Realtime subscription + safe polling fallback when Supabase mode is active
  useEffect(() => {
    if (!resolvedPointCode || storageMode !== 'supabase') return;

    const unsubscribe = teamChatRepository.subscribeToPointMessages(
      resolvedPointCode,
      ({ eventType, newMessage, oldId }) => {
        if (eventType === 'INSERT' && newMessage) {
          setMessages((prev) => {
            if (prev.some((m) => m.id === newMessage.id)) return prev;
            shouldScrollToBottomRef.current = true;
            return [...prev, newMessage].sort((a, b) =>
              a.created_at.localeCompare(b.created_at)
            );
          });
        } else if (eventType === 'UPDATE' && newMessage) {
          setMessages((prev) =>
            prev.map((m) => (m.id === newMessage.id ? newMessage : m))
          );
        } else if (eventType === 'DELETE' && oldId) {
          setMessages((prev) => prev.filter((m) => m.id !== oldId));
        }
      }
    );

    const pollInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void teamChatRepository
          .loadMessages(resolvedPointCode)
          .then((res) => {
            setMessages(res.messages);
            setStorageMode(res.storageMode);
          })
          .catch(() => undefined);
      }
    }, 15000);

    return () => {
      unsubscribe();
      window.clearInterval(pollInterval);
    };
  }, [resolvedPointCode, storageMode]);

  const pinnedMessage = useMemo(() => {
    const pinned = messages.filter((m) => m.is_pinned);
    return pinned.length > 0 ? pinned[pinned.length - 1] : null;
  }, [messages]);

  const importantStopCount = useMemo(
    () =>
      messages.filter(
        (m) => m.tag === 'важно' || m.tag === 'стоп' || m.tag === 'поломка'
      ).length,
    [messages]
  );

  const attachmentsCount = useMemo(
    () => messages.filter((m) => Boolean(m.attachment_type && m.attachment_data)).length,
    [messages]
  );

  const filteredMessages = useMemo(() => {
    if (activeFilter === 'important_stop') {
      return messages.filter(
        (m) => m.tag === 'важно' || m.tag === 'стоп' || m.tag === 'поломка'
      );
    }
    if (activeFilter === 'attachments') {
      return messages.filter((m) => Boolean(m.attachment_type && m.attachment_data));
    }
    return messages;
  }, [messages, activeFilter]);

  const firstUnreadMessageId = useMemo(() => {
    const found = filteredMessages.find((msg) => {
      if (isSameActorName(msg.sender_name, currentUser)) return false;
      return (Date.parse(msg.created_at) || 0) > entrySeenMsRef.current;
    });
    return found?.id || null;
  }, [filteredMessages, currentUser]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedPointCode || isSending) return;
    const cleanText = draftText.trim();
    if (!cleanText && !draftAttachmentData) {
      triggerHaptic('error');
      return;
    }

    setIsSending(true);
    try {
      const { message, storageMode: mode } = await teamChatRepository.sendMessage(
        resolvedPointCode,
        {
          senderName: actorName,
          senderRole: actorRole,
          tag: draftTag,
          text: cleanText,
          attachmentType: draftAttachmentType,
          attachmentData: draftAttachmentData,
          isPinned: draftPin,
        }
      );

      setStorageMode(mode);
      markSectionSeen(resolvedPointCode, 'chat');
      shouldScrollToBottomRef.current = true;
      setMessages((prev) => {
        const cleaned = draftPin
          ? prev.map((m) => (m.is_pinned ? { ...m, is_pinned: false } : m))
          : prev;
        if (cleaned.some((m) => m.id === message.id)) {
          return cleaned.map((m) => (m.id === message.id ? message : m));
        }
        return [...cleaned, message];
      });

      setDraftText('');
      setDraftTag('обычное');
      setDraftPin(false);
      setDraftAttachmentType(null);
      setDraftAttachmentData(null);
      triggerHaptic('success');
    } catch (err) {
      triggerHaptic('error');
      showToast(err instanceof Error ? err.message : 'Не удалось отправить сообщение');
    } finally {
      setIsSending(false);
    }
  };

  const handleTogglePin = async (msg: TeamChatMessage) => {
    if (!resolvedPointCode) return;
    const nextPinned = !msg.is_pinned;
    triggerHaptic('light');

    setMessages((prev) =>
      prev.map((m) => {
        if (m.id === msg.id) return { ...m, is_pinned: nextPinned };
        if (nextPinned && m.is_pinned) return { ...m, is_pinned: false };
        return m;
      })
    );

    try {
      const { storageMode: mode } = await teamChatRepository.togglePinMessage(
        resolvedPointCode,
        msg.id,
        nextPinned
      );
      setStorageMode(mode);
      showToast(nextPinned ? 'Объявление закреплено вверху чата' : 'Объявление откреплено');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось изменить закреп');
      void loadFeed(true);
    }
  };

  const handleToggleAck = async (msg: TeamChatMessage) => {
    if (!resolvedPointCode) return;
    triggerHaptic('light');

    const currAck = Array.isArray(msg.reactions?.ack) ? msg.reactions.ack : [];
    const hasActor = currAck.some(
      (name) => name.toLowerCase() === actorName.toLowerCase()
    );
    const optimisticAck = hasActor
      ? currAck.filter((name) => name.toLowerCase() !== actorName.toLowerCase())
      : [...currAck, actorName];

    setMessages((prev) =>
      prev.map((m) =>
        m.id === msg.id ? { ...m, reactions: { ...m.reactions, ack: optimisticAck } } : m
      )
    );

    try {
      const { reactions, storageMode: mode } = await teamChatRepository.toggleAckReaction(
        resolvedPointCode,
        msg.id,
        actorName,
        msg.reactions
      );
      setStorageMode(mode);
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, reactions } : m))
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось сохранить отметку');
      void loadFeed(true);
    }
  };

  const handleDeleteMessage = async (msg: TeamChatMessage) => {
    if (!resolvedPointCode) return;
    triggerHaptic('warning');
    setMessages((prev) => prev.filter((m) => m.id !== msg.id));
    try {
      const { storageMode: mode } = await teamChatRepository.deleteMessage(
        resolvedPointCode,
        msg.id
      );
      setStorageMode(mode);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось удалить сообщение');
      void loadFeed(true);
    }
  };

  const handleAddToHandoverTasks = async (msg: TeamChatMessage): Promise<boolean> => {
    if (!resolvedPointCode) return false;
    try {
      const { bundles } = await handoverRepository.loadHandovers(resolvedPointCode, {
        defaultFromEmployee: actorName,
      });
      const currentHandover = bundles[0]?.handover;
      if (!currentHandover) {
        showToast('Не найдена активная передача смены');
        return false;
      }

      const baseText = msg.text.trim();
      const attSummary = msg.attachment_data
        ? getAttachmentDraftTitle(msg.attachment_data)
        : '';
      const taskTitle =
        baseText && attSummary
          ? `${baseText} (${attSummary})`
          : baseText || attSummary || 'Задача из командного чата';

      const priority =
        msg.tag === 'важно' || msg.tag === 'стоп' || msg.tag === 'поломка'
          ? 'важно'
          : 'обычная';

      await handoverRepository.addTask(resolvedPointCode, currentHandover.id, {
        title: taskTitle.slice(0, 220),
        priority,
      });

      triggerHaptic('success');
      showToast('Добавлено в задачи следующей смене');
      return true;
    } catch (err) {
      triggerHaptic('error');
      showToast(
        err instanceof Error
          ? err.message
          : 'Не удалось добавить задачу в Передачу смены'
      );
      return false;
    }
  };

  const handleOpenAttachment = (msg: TeamChatMessage) => {
    const att = msg.attachment_data;
    if (!att) return;
    triggerHaptic('light');

    if (att.kind === 'ttk') {
      onNavigateToTtk(att.ttkId);
    } else if (att.kind === 'revision') {
      onNavigateToRevision(att.revisionId);
    } else if (att.kind === 'handover') {
      onNavigateToHandover(att.handoverId);
    } else if (att.kind === 'booking') {
      if (att.bookingId) {
        onNavigateToBooking(att.bookingDate, att.bookingId);
      } else {
        setInspectedAdHocBooking(att);
      }
    }
  };

  const renderPinnedIcon = (tag: TeamChatTag) => {
    if (tag === 'стоп') return <Ban className="w-4 h-4 text-rose-500 flex-shrink-0" />;
    if (tag === 'важно') {
      return <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0" />;
    }
    if (tag === 'поломка') {
      return <Wrench className="w-4 h-4 text-orange-500 flex-shrink-0" />;
    }
    return <Pin className="w-4 h-4 text-emerald-500 flex-shrink-0" />;
  };

  return (
    <div className="px-3.5 py-3 pb-24 space-y-3">
      {/* Top navigation row */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onBack();
          }}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-[#161B22] hover:bg-gray-200 dark:hover:bg-[#30363D]/60 border border-gray-200 dark:border-[#30363D] text-xs font-bold text-gray-800 dark:text-[#F0F6FC] transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Назад в Premium</span>
        </button>

        <div className="flex items-center gap-1.5 min-w-0">
          {pointBadgeLabel && (
            <span className="text-[11px] font-semibold text-gray-500 dark:text-[#8B949E] truncate flex items-center gap-1">
              <Store className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
              <span className="truncate">{pointBadgeLabel}</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              void loadFeed(true);
            }}
            disabled={isRefreshing}
            title="Обновить чат"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-gray-100 dark:bg-[#161B22] border border-gray-200 dark:border-[#30363D] text-gray-600 dark:text-[#8B949E] hover:text-gray-900 dark:hover:text-[#F0F6FC] flex items-center justify-center transition cursor-pointer flex-shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Header */}
      <div className="space-y-0.5">
        <h2 className="text-lg font-extrabold text-gray-900 dark:text-[#F0F6FC] flex items-center gap-2">
          <MessageSquare className="w-5 h-5 text-emerald-500 flex-shrink-0" />
          <span>Командный мини-чат</span>
        </h2>
        <p className="text-xs text-gray-500 dark:text-[#8B949E]">
          Стоп-лист, оперативные заметки и карточки точки
        </p>
      </div>

      {/* Toast notification */}
      {toastMessage && (
        <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs font-bold text-emerald-700 dark:text-emerald-300">
          {toastMessage}
        </div>
      )}

      {/* Local fallback notice if SQL table is not created yet */}
      {storageMode === 'local_fallback' && (
        <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5 text-xs">
          <AlertCircle className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
          <div className="text-amber-800 dark:text-amber-200 leading-snug">
            Таблица <span className="font-bold">team_chat_messages</span> ещё не создана в
            Supabase — сообщения временно сохраняются локально на устройстве.
          </div>
        </div>
      )}

      {loadError && (
        <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-700 dark:text-rose-300">
          {loadError}
        </div>
      )}

      {/* Pinned Announcement Banner */}
      {pinnedMessage && (
        <div className="p-3 rounded-2xl bg-emerald-500/10 dark:bg-[#161B22] border border-emerald-500/45 shadow-sm space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {renderPinnedIcon(pinnedMessage.tag)}
              <div className="min-w-0">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                  Закреплено · {pinnedMessage.sender_name}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleTogglePin(pinnedMessage)}
              title="Открепить объявление"
              className="min-h-[32px] px-2 rounded-lg text-[11px] font-bold text-gray-600 dark:text-[#8B949E] hover:bg-black/5 dark:hover:bg-white/5 inline-flex items-center gap-1 cursor-pointer flex-shrink-0"
            >
              <PinOff className="w-3.5 h-3.5" />
              <span>Открепить</span>
            </button>
          </div>

          {pinnedMessage.text.trim() && (
            <p className="text-xs font-semibold text-gray-900 dark:text-[#F0F6FC] leading-snug line-clamp-3">
              {pinnedMessage.text}
            </p>
          )}

          {pinnedMessage.attachment_data && (
            <button
              type="button"
              onClick={() => handleOpenAttachment(pinnedMessage)}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer"
            >
              <span>{getAttachmentDraftTitle(pinnedMessage.attachment_data)}</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {/* Filter Tabs */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setActiveFilter('all');
          }}
          className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
            activeFilter === 'all'
              ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
              : 'bg-white dark:bg-[#161B22] border-gray-200 dark:border-[#30363D] text-gray-600 dark:text-[#8B949E]'
          }`}
        >
          Все ({messages.length})
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setActiveFilter('important_stop');
          }}
          className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
            activeFilter === 'important_stop'
              ? 'bg-rose-500/15 border-rose-500/50 text-rose-700 dark:text-rose-300'
              : 'bg-white dark:bg-[#161B22] border-gray-200 dark:border-[#30363D] text-gray-600 dark:text-[#8B949E]'
          }`}
        >
          Важно / Стоп ({importantStopCount})
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setActiveFilter('attachments');
          }}
          className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
            activeFilter === 'attachments'
              ? 'bg-blue-500/15 border-blue-500/50 text-blue-700 dark:text-blue-300'
              : 'bg-white dark:bg-[#161B22] border-gray-200 dark:border-[#30363D] text-gray-600 dark:text-[#8B949E]'
          }`}
        >
          Вложения ({attachmentsCount})
        </button>
      </div>

      {/* Messages Feed */}
      <div
        ref={feedContainerRef}
        className="max-h-[48vh] min-h-[240px] overflow-y-auto space-y-2.5 pr-0.5 rounded-2xl"
      >
        {isLoading ? (
          <div className="py-14 flex flex-col items-center justify-center gap-2.5 text-gray-500 dark:text-[#8B949E]">
            <Loader2 className="w-7 h-7 animate-spin text-emerald-500" />
            <span className="text-xs font-semibold">Загружаем сообщения точки...</span>
          </div>
        ) : filteredMessages.length === 0 ? (
          <div className="p-6 rounded-2xl bg-white dark:bg-[#161B22] border border-dashed border-gray-300 dark:border-[#30363D] text-center space-y-2">
            <MessageSquare className="w-7 h-7 text-emerald-500 mx-auto" />
            <div className="text-sm font-extrabold text-gray-900 dark:text-[#F0F6FC]">
              {activeFilter === 'all'
                ? 'В чате смены пока пусто'
                : 'По этому фильтру сообщений нет'}
            </div>
            <p className="text-xs text-gray-500 dark:text-[#8B949E] leading-relaxed">
              Напишите заметку по смене, отметьте стоп-лист или прикрепите карточку ТТК,
              ревизии, смены или брони через кнопку «+».
            </p>
          </div>
        ) : (
          filteredMessages.map((msg) => (
            <React.Fragment key={msg.id}>
              {msg.id === firstUnreadMessageId && (
                <div className="flex items-center gap-2 py-1">
                  <div className="h-px flex-1 bg-rose-500/50" />
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-rose-500 dark:text-rose-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                    <span>Новые сообщения</span>
                  </span>
                  <div className="h-px flex-1 bg-rose-500/50" />
                </div>
              )}
              <TeamChatMessageCard
                message={msg}
                currentActorName={actorName}
                onToggleAck={handleToggleAck}
                onTogglePin={handleTogglePin}
                onAddToHandoverTasks={handleAddToHandoverTasks}
                onOpenAttachment={handleOpenAttachment}
                onDeleteMessage={handleDeleteMessage}
              />
            </React.Fragment>
          ))
        )}
      </div>

      {/* Composer Card (inline in flow so it never overlaps global bottom nav) */}
      <form
        onSubmit={handleSendMessage}
        className="p-3 rounded-2xl bg-white dark:bg-[#161B22] border border-gray-200 dark:border-[#30363D] shadow-sm space-y-2.5"
      >
        {/* Selected attachment preview strip */}
        {draftAttachmentData && (
          <div className="px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/35 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 truncate">
              Прикреплено: {getAttachmentDraftTitle(draftAttachmentData)}
            </span>
            <button
              type="button"
              onClick={() => {
                setDraftAttachmentType(null);
                setDraftAttachmentData(null);
              }}
              className="min-h-[28px] min-w-[28px] rounded-lg hover:bg-black/10 dark:hover:bg-white/10 text-emerald-700 dark:text-emerald-300 flex items-center justify-center cursor-pointer flex-shrink-0"
              aria-label="Убрать вложение"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Tag & Pin Bar */}
        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <div className="flex items-center gap-1 flex-wrap">
            {TAG_OPTIONS.map((opt) => {
              const active = draftTag === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setDraftTag(opt.id);
                  }}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold transition cursor-pointer ${
                    active
                      ? opt.activeClass
                      : 'bg-gray-50 dark:bg-[#0D1117] border-gray-200 dark:border-[#30363D] text-gray-600 dark:text-[#8B949E]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setDraftPin((prev) => !prev);
            }}
            className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer ${
              draftPin
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                : 'bg-gray-50 dark:bg-[#0D1117] border-gray-200 dark:border-[#30363D] text-gray-600 dark:text-[#8B949E]'
            }`}
          >
            <Pin className="w-3 h-3" />
            <span>Закрепить</span>
          </button>
        </div>

        {/* Input Row */}
        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setIsPickerOpen(true);
            }}
            title="Прикрепить ТТК, ревизию, смену или бронь"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-gray-100 dark:bg-[#0D1117] hover:bg-gray-200 dark:hover:bg-[#30363D]/60 border border-gray-200 dark:border-[#30363D] text-gray-800 dark:text-[#F0F6FC] flex items-center justify-center transition cursor-pointer flex-shrink-0"
            aria-label="Прикрепить карточку"
          >
            <Plus className="w-5 h-5" />
          </button>

          <textarea
            rows={2}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSendMessage(e);
              }
            }}
            placeholder="Сообщение команде смены..."
            className="flex-1 min-h-[44px] max-h-28 px-3 py-2.5 rounded-xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] text-xs font-medium text-gray-900 dark:text-[#F0F6FC] placeholder:text-gray-400 dark:placeholder:text-[#8B949E] focus:outline-none focus:border-emerald-500 resize-none"
          />

          <button
            type="submit"
            disabled={isSending || (!draftText.trim() && !draftAttachmentData)}
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#10B981] hover:bg-emerald-500 disabled:opacity-45 text-white flex items-center justify-center transition cursor-pointer flex-shrink-0"
            aria-label="Отправить сообщение"
          >
            {isSending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
        </div>
      </form>

      {/* Attachment Picker Modal */}
      <TeamChatAttachmentPickerModal
        isOpen={isPickerOpen}
        pointCode={resolvedPointCode}
        activePointId={activePointId}
        venueName={currentUser?.workplace_name}
        actorName={actorName}
        onClose={() => setIsPickerOpen(false)}
        onSelectAttachment={(type, data) => {
          setDraftAttachmentType(type);
          setDraftAttachmentData(data);
        }}
      />

      {/* Ad-hoc Booking Detail Sheet (if booking wasn't saved to bookings table) */}
      {inspectedAdHocBooking && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setInspectedAdHocBooking(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#161B22] border-t sm:border border-gray-200 dark:border-[#30363D] rounded-t-3xl sm:rounded-3xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarCheck2 className="w-5 h-5 text-blue-500" />
                <h3 className="text-base font-extrabold text-gray-900 dark:text-[#F0F6FC]">
                  Карточка брони
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectedAdHocBooking(null)}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-gray-100 dark:bg-[#0D1117] text-gray-500 dark:text-[#8B949E] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-gray-50 dark:bg-[#0D1117] border border-gray-200 dark:border-[#30363D] space-y-1.5 text-xs">
              <div className="text-sm font-extrabold text-gray-900 dark:text-[#F0F6FC]">
                {inspectedAdHocBooking.guestName} · {inspectedAdHocBooking.guestsCount} гост.
              </div>
              <div className="text-gray-600 dark:text-[#8B949E]">
                Дата и время: {formatDateRu(inspectedAdHocBooking.bookingDate)} в{' '}
                {inspectedAdHocBooking.startTime}
              </div>
              {inspectedAdHocBooking.tableLabel && (
                <div className="text-gray-600 dark:text-[#8B949E]">
                  Стол: {inspectedAdHocBooking.tableLabel}
                  {inspectedAdHocBooking.zoneLabel
                    ? ` (${inspectedAdHocBooking.zoneLabel})`
                    : ''}
                </div>
              )}
              {inspectedAdHocBooking.guestPhone && (
                <div className="text-gray-600 dark:text-[#8B949E]">
                  Телефон: {inspectedAdHocBooking.guestPhone}
                </div>
              )}
              {inspectedAdHocBooking.notes && (
                <div className="text-gray-800 dark:text-[#F0F6FC] pt-1 border-t border-gray-200 dark:border-[#30363D]">
                  {inspectedAdHocBooking.notes}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                const targetDate = inspectedAdHocBooking.bookingDate;
                setInspectedAdHocBooking(null);
                onNavigateToBooking(targetDate);
              }}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>Открыть модуль «Бронирование»</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
