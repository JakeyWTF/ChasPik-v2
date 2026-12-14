import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Ban,
  BookOpen,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ListPlus,
  Loader2,
  Pin,
  PinOff,
  Trash2,
  Wrench,
} from 'lucide-react';
import React, { useState } from 'react';
import { formatHandoverDateRu } from '../../data/handoverDefaults';
import { formatDateRu } from '../../data/revisionDefaults';
import type { TeamChatMessage, TeamChatTag } from '../../types/teamChat';

interface TeamChatMessageCardProps {
  message: TeamChatMessage;
  currentActorName: string;
  onToggleAck: (message: TeamChatMessage) => Promise<void> | void;
  onTogglePin: (message: TeamChatMessage) => Promise<void> | void;
  onAddToHandoverTasks: (message: TeamChatMessage) => Promise<boolean>;
  onOpenAttachment: (message: TeamChatMessage) => void;
  onDeleteMessage?: (message: TeamChatMessage) => Promise<void> | void;
}

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const hhmm = date.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (sameDay) return hhmm;
  const ddmm = date.toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
  });
  return `${ddmm} · ${hhmm}`;
}

function getTagMeta(tag: TeamChatTag): {
  label: string;
  textClass: string;
  borderClass: string;
  icon: React.ComponentType<{ className?: string }> | null;
} {
  if (tag === 'стоп') {
    return {
      label: 'СТОП-ЛИСТ',
      textClass: 'text-rose-600 dark:text-rose-300',
      borderClass: 'border-rose-500/40 bg-rose-500/5',
      icon: Ban,
    };
  }
  if (tag === 'важно') {
    return {
      label: 'ВАЖНО',
      textClass: 'text-amber-600 dark:text-amber-300',
      borderClass: 'border-amber-500/40 bg-amber-500/5',
      icon: AlertTriangle,
    };
  }
  if (tag === 'поломка') {
    return {
      label: 'ПОЛОМКА',
      textClass: 'text-orange-600 dark:text-orange-300',
      borderClass: 'border-orange-500/40 bg-orange-500/5',
      icon: Wrench,
    };
  }
  return {
    label: '',
    textClass: 'text-gray-500 dark:text-[#8B949E]',
    borderClass: 'border-gray-200 dark:border-[#30363D] bg-white dark:bg-[#161B22]',
    icon: null,
  };
}

export const TeamChatMessageCard: React.FC<TeamChatMessageCardProps> = ({
  message,
  currentActorName,
  onToggleAck,
  onTogglePin,
  onAddToHandoverTasks,
  onOpenAttachment,
  onDeleteMessage,
}) => {
  const [isSendingTask, setIsSendingTask] = useState(false);
  const [addedToTask, setAddedToTask] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const tagMeta = getTagMeta(message.tag);
  const TagIcon = tagMeta.icon;
  const ackList = Array.isArray(message.reactions?.ack) ? message.reactions.ack : [];
  const hasUserAck = ackList.some(
    (name) => name.toLowerCase() === currentActorName.trim().toLowerCase()
  );
  const isOwnMessage =
    message.sender_name.trim().toLowerCase() === currentActorName.trim().toLowerCase();

  const handleSendToTasks = async () => {
    if (isSendingTask) return;
    setIsSendingTask(true);
    try {
      const ok = await onAddToHandoverTasks(message);
      if (ok) {
        setAddedToTask(true);
        window.setTimeout(() => setAddedToTask(false), 3200);
      }
    } finally {
      setIsSendingTask(false);
    }
  };

  const renderAttachment = () => {
    const att = message.attachment_data;
    if (!att) return null;

    if (att.kind === 'ttk') {
      return (
        <div className="p-2.5 rounded-xl bg-indigo-500/8 dark:bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center flex-shrink-0 mt-0.5">
              <BookOpen className="w-4 h-4 text-indigo-500 dark:text-indigo-300" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
                ТТК {att.category ? `· ${att.category}` : ''}
              </div>
              <div className="text-xs font-extrabold text-gray-900 dark:text-[#F0F6FC] truncate">
                {att.title}
              </div>
              {(att.yieldLabel || att.ingredientsCount) && (
                <div className="text-[11px] text-gray-600 dark:text-[#8B949E] truncate">
                  {att.yieldLabel ? `Выход: ${att.yieldLabel}` : ''}
                  {att.yieldLabel && att.ingredientsCount ? ' · ' : ''}
                  {att.ingredientsCount ? `${att.ingredientsCount} ингр.` : ''}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenAttachment(message)}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold inline-flex items-center gap-1 flex-shrink-0 transition cursor-pointer"
          >
            <span>Открыть</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      );
    }

    if (att.kind === 'revision') {
      const pct =
        att.totalCount > 0 ? Math.round((att.enteredCount / att.totalCount) * 100) : 0;
      return (
        <div className="p-2.5 rounded-xl bg-teal-500/8 dark:bg-teal-500/10 border border-teal-500/30 flex items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-teal-500/15 border border-teal-500/30 flex items-center justify-center flex-shrink-0 mt-0.5">
              <ClipboardCheck className="w-4 h-4 text-teal-600 dark:text-teal-300" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-teal-600 dark:text-teal-300">
                Ревизия {att.revisionDate ? `· ${formatDateRu(att.revisionDate)}` : ''}
              </div>
              <div className="text-xs font-extrabold text-gray-900 dark:text-[#F0F6FC] truncate">
                {att.title}
              </div>
              <div className="text-[11px] text-gray-600 dark:text-[#8B949E]">
                Прогресс: {att.enteredCount} из {att.totalCount} ({pct}%)
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenAttachment(message)}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-bold inline-flex items-center gap-1 flex-shrink-0 transition cursor-pointer"
          >
            <span>Открыть</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      );
    }

    if (att.kind === 'handover') {
      return (
        <div className="p-2.5 rounded-xl bg-amber-500/8 dark:bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center flex-shrink-0 mt-0.5">
              <ArrowLeftRight className="w-4 h-4 text-amber-600 dark:text-amber-300" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                Передача смены · {formatHandoverDateRu(att.shiftDate)}
              </div>
              <div className="text-xs font-extrabold text-gray-900 dark:text-[#F0F6FC] truncate">
                {att.fromEmployee || 'Сдающий'} → {att.toEmployee || 'Принимающий'}
              </div>
              <div className="text-[11px] text-gray-600 dark:text-[#8B949E] truncate">
                Чек-лист {att.checklistDoneCount}/{att.checklistTotalCount} · Задач:{' '}
                {att.openTasksCount}
                {att.cashStatus ? ` · Касса: ${att.cashStatus}` : ''}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenAttachment(message)}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold inline-flex items-center gap-1 flex-shrink-0 transition cursor-pointer"
          >
            <span>Открыть</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      );
    }

    if (att.kind === 'booking') {
      return (
        <div className="p-2.5 rounded-xl bg-blue-500/8 dark:bg-blue-500/10 border border-blue-500/30 flex items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-500/15 border border-blue-500/30 flex items-center justify-center flex-shrink-0 mt-0.5">
              <CalendarCheck2 className="w-4 h-4 text-blue-600 dark:text-blue-300" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-blue-600 dark:text-blue-300">
                Бронь · {formatDateRu(att.bookingDate)} в {att.startTime}
              </div>
              <div className="text-xs font-extrabold text-gray-900 dark:text-[#F0F6FC] truncate">
                {att.guestName} ({att.guestsCount} гост.)
              </div>
              <div className="text-[11px] text-gray-600 dark:text-[#8B949E] truncate">
                {att.tableLabel ? `Стол ${att.tableLabel}` : 'Стол не указан'}
                {att.zoneLabel ? ` (${att.zoneLabel})` : ''}
                {att.notes ? ` · ${att.notes}` : ''}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenAttachment(message)}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold inline-flex items-center gap-1 flex-shrink-0 transition cursor-pointer"
          >
            <span>Открыть</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      );
    }

    return null;
  };

  return (
    <article
      className={`p-3 rounded-2xl border transition space-y-2 ${tagMeta.borderClass}`}
    >
      {/* Top metadata line — clean inline typography, zero pills */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap text-xs">
            <span className="font-extrabold text-gray-900 dark:text-[#F0F6FC] truncate">
              {message.sender_name}
            </span>
            {message.sender_role && (
              <span className="text-[11px] font-medium text-gray-500 dark:text-[#8B949E]">
                · {message.sender_role}
              </span>
            )}
            <span className="text-[11px] font-medium text-gray-400 dark:text-[#8B949E]">
              · {formatMessageTime(message.created_at)}
            </span>
          </div>

          {(TagIcon || message.is_pinned) && (
            <div className="flex items-center gap-2.5 mt-0.5 text-[10px] font-extrabold uppercase tracking-wider">
              {TagIcon && (
                <span className={`inline-flex items-center gap-1 ${tagMeta.textClass}`}>
                  <TagIcon className="w-3 h-3" />
                  <span>{tagMeta.label}</span>
                </span>
              )}
              {message.is_pinned && (
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-300">
                  <Pin className="w-3 h-3" />
                  <span>Закреплено</span>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Pin & delete quick controls */}
        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            type="button"
            onClick={() => onTogglePin(message)}
            title={message.is_pinned ? 'Открепить сообщение' : 'Закрепить вверху чата'}
            className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center transition cursor-pointer ${
              message.is_pinned
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                : 'text-gray-400 dark:text-[#8B949E] hover:bg-gray-100 dark:hover:bg-[#0D1117]'
            }`}
          >
            {message.is_pinned ? (
              <PinOff className="w-3.5 h-3.5" />
            ) : (
              <Pin className="w-3.5 h-3.5" />
            )}
          </button>

          {onDeleteMessage && isOwnMessage && (
            confirmDelete ? (
              <button
                type="button"
                onClick={() => {
                  setConfirmDelete(false);
                  void onDeleteMessage(message);
                }}
                className="min-h-[34px] px-2 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
              >
                Удалить?
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                title="Удалить сообщение"
                className="min-h-[34px] min-w-[34px] rounded-lg text-gray-400 dark:text-[#8B949E] hover:text-rose-500 hover:bg-gray-100 dark:hover:bg-[#0D1117] flex items-center justify-center transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )
          )}
        </div>
      </div>

      {/* Text body */}
      {message.text.trim().length > 0 && (
        <p className="text-[13px] leading-relaxed text-gray-800 dark:text-[#F0F6FC] whitespace-pre-wrap break-words">
          {message.text}
        </p>
      )}

      {/* Embedded entity card */}
      {renderAttachment()}

      {/* Action row: ✅ Принято + В задачи сменщику */}
      <div className="pt-1 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => onToggleAck(message)}
            className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
              hasUserAck
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-gray-50 dark:bg-[#0D1117] border-gray-200 dark:border-[#30363D] text-gray-600 dark:text-[#8B949E] hover:text-gray-900 dark:hover:text-[#F0F6FC]'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Принято</span>
            {ackList.length > 0 && (
              <span className="font-extrabold tabular-nums">({ackList.length})</span>
            )}
          </button>

          {ackList.length > 0 && (
            <span className="text-[10px] text-gray-500 dark:text-[#8B949E] truncate max-w-[160px]">
              {ackList.join(', ')}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleSendToTasks()}
          disabled={isSendingTask}
          className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
            addedToTask
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
              : 'bg-gray-50 dark:bg-[#0D1117] border-gray-200 dark:border-[#30363D] text-gray-700 dark:text-[#F0F6FC] hover:border-amber-400/60'
          }`}
        >
          {isSendingTask ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : addedToTask ? (
            <Check className="w-3.5 h-3.5" />
          ) : (
            <ListPlus className="w-3.5 h-3.5 text-amber-500" />
          )}
          <span>{addedToTask ? 'Добавлено в смену' : 'В задачи сменщику'}</span>
        </button>
      </div>
    </article>
  );
};
