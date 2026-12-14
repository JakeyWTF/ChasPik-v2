import { AlertTriangle, Check, CopyPlus, ListTodo, Plus, Trash2 } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { HandoverTaskPriority, ShiftHandoverTask } from '../../types/handover';

interface HandoverTasksCardProps {
  tasks: ShiftHandoverTask[];
  previousOpenTasks: ShiftHandoverTask[];
  newTaskIds?: Set<string>;
  onAddTask: (payload: { title: string; priority: HandoverTaskPriority }) => void;
  onToggleTaskCompleted: (taskId: string, nextCompleted: boolean) => void;
  onToggleTaskPriority: (taskId: string, nextPriority: HandoverTaskPriority) => void;
  onDeleteTask: (taskId: string) => void;
  onCarryOverPreviousTasks: () => void;
}

export function HandoverTasksCard({
  tasks,
  previousOpenTasks,
  newTaskIds,
  onAddTask,
  onToggleTaskCompleted,
  onToggleTaskPriority,
  onDeleteTask,
  onCarryOverPreviousTasks,
}: HandoverTasksCardProps) {
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<HandoverTaskPriority>('обычная');

  const sortedTasks = useMemo(() => {
    return [...tasks].sort((a, b) => {
      if (a.is_completed !== b.is_completed) {
        return a.is_completed ? 1 : -1;
      }
      if (a.priority !== b.priority) {
        return a.priority === 'важно' ? -1 : 1;
      }
      return a.created_at.localeCompare(b.created_at);
    });
  }, [tasks]);

  const completedCount = useMemo(
    () => tasks.filter((t) => t.is_completed).length,
    [tasks]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = title.trim();
    if (!clean) return;
    onAddTask({ title: clean, priority });
    setTitle('');
    setPriority('обычная');
  };

  return (
    <section
      aria-label="Задачи сменщику"
      className="bg-[#161B22] border border-[#30363D] rounded-2xl p-3.5 space-y-3"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <ListTodo className="w-4 h-4 text-[#F59E0B] shrink-0" />
          <h2 className="text-sm font-semibold text-[#F0F6FC]">Задачи сменщику</h2>
        </div>

        <span className="text-xs text-[#8B949E] tabular-nums">
          {tasks.length === 0
            ? 'Задач пока нет'
            : `Выполнено: ${completedCount} / ${tasks.length}`}
        </span>
      </div>

      {/* Quick add task form */}
      <form onSubmit={handleSubmit} className="space-y-2">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Поручение на следующую смену..."
            aria-label="Текст задачи сменщику"
            className="flex-1 min-w-0 min-h-[42px] px-3 py-2 rounded-xl bg-[#0D1117] border border-[#30363D] focus:border-[#2563EB] text-xs sm:text-sm text-[#F0F6FC] placeholder-[#6E7681] outline-none"
          />
          <button
            type="button"
            onClick={() =>
              setPriority((prev) => (prev === 'важно' ? 'обычная' : 'важно'))
            }
            aria-pressed={priority === 'важно'}
            title="Переключить важность задачи"
            className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
              priority === 'важно'
                ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                : 'bg-[#0D1117] border-[#30363D] text-[#8B949E] hover:text-[#F0F6FC]'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{priority === 'важно' ? 'Важно' : 'Обычная'}</span>
          </button>
        </div>

        <button
          type="submit"
          disabled={!title.trim()}
          className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>Добавить задачу сменщику</span>
        </button>
      </form>

      {/* Carry over unfinished tasks from previous shift if current handover has none */}
      {tasks.length === 0 && previousOpenTasks.length > 0 && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-amber-200">
            С прошлой смены остались незавершённые задачи ({previousOpenTasks.length})
          </div>
          <button
            type="button"
            onClick={onCarryOverPreviousTasks}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#1F1600] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <CopyPlus className="w-3.5 h-3.5" />
            <span>Перенести сюда</span>
          </button>
        </div>
      )}

      {/* Tasks list */}
      {sortedTasks.length > 0 && (
        <div className="space-y-2 pt-0.5">
          {sortedTasks.map((task) => (
            <div
              key={task.id}
              className={`rounded-xl border p-2.5 flex items-start gap-2.5 transition-colors ${
                task.is_completed
                  ? 'bg-[#0D1117]/65 border-[#10B981]/30'
                  : task.priority === 'важно'
                  ? 'bg-[#0D1117] border-amber-500/45'
                  : 'bg-[#0D1117] border-[#30363D]'
              }`}
            >
              <button
                type="button"
                onClick={() => onToggleTaskCompleted(task.id, !task.is_completed)}
                aria-label={task.is_completed ? 'Вернуть задачу в работу' : 'Отметить выполненной'}
                className={`w-8 h-8 mt-0.5 rounded-lg border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                  task.is_completed
                    ? 'bg-[#10B981] border-[#10B981] text-[#052E1E]'
                    : 'bg-[#161B22] border-[#30363D] hover:border-[#10B981]/60 text-transparent'
                }`}
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
              </button>

              <div className="flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => onToggleTaskCompleted(task.id, !task.is_completed)}
                  className="w-full text-left cursor-pointer"
                >
                  <div
                    className={`text-xs sm:text-sm leading-snug ${
                      task.is_completed
                        ? 'line-through text-[#8B949E]'
                        : 'text-[#F0F6FC] font-medium'
                    }`}
                  >
                    {task.title}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] mt-0.5">
                    {newTaskIds?.has(task.id) && (
                      <>
                        <span className="inline-flex items-center gap-1 text-rose-400 font-bold">
                          <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                          <span>Новое</span>
                        </span>
                        <span className="text-[#484F58]" aria-hidden="true">
                          ·
                        </span>
                      </>
                    )}
                    <span
                      className={
                        task.priority === 'важно' && !task.is_completed
                          ? 'text-amber-400 font-semibold'
                          : 'text-[#8B949E]'
                      }
                    >
                      {task.priority === 'важно' ? 'Важно' : 'Обычная'}
                    </span>
                    {task.is_completed && task.completed_by && (
                      <>
                        <span className="text-[#484F58]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-[#34D399]">Выполнил(а): {task.completed_by}</span>
                      </>
                    )}
                  </div>
                </button>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onToggleTaskPriority(
                      task.id,
                      task.priority === 'важно' ? 'обычная' : 'важно'
                    )
                  }
                  title="Изменить приоритет"
                  aria-label="Изменить приоритет"
                  className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                    task.priority === 'важно'
                      ? 'text-amber-400 bg-amber-500/12'
                      : 'text-[#8B949E] hover:text-amber-300 hover:bg-[#21262D]'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteTask(task.id)}
                  aria-label="Удалить задачу"
                  className="w-8 h-8 rounded-lg text-[#8B949E] hover:text-red-400 hover:bg-red-500/10 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
