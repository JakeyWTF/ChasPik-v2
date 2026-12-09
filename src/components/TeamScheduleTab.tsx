import React, { useState, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  ChevronLeft, ChevronRight, ChevronDown, Repeat, Handshake, AlertTriangle,
  Calendar, Plus, Clock, Sparkles, Wand2, RefreshCw, Trash2, UserCheck, CheckCircle2, X, Check, FileDown, Store, Copy, Undo2, StickyNote, Loader2
} from 'lucide-react';
import { PlannedShift, User, ScheduleMode, PlanStats, FixedPattern, RateType, TeamNote } from '../types';
import { triggerHaptic } from '../lib/telegram';
import { PlannedShiftModal } from './PlannedShiftModal';
import { TeamScheduleExportModal } from './TeamScheduleExportModal';
import { normalizeRateType } from '../services/supabaseService';
import { getCurrencySymbol } from '../lib/currency';
import { useLanguage } from '../contexts/LanguageContext';
import { pluralize } from '../lib/i18n';
import confetti from 'canvas-confetti';

export interface PlannedShiftSavePayload {
  shift_id?: string;
  date: string;
  target_user_id: string;
  is_day_off: number;
  start_time: string;
  end_time: string;
  comment?: string;
  schedule_type?: ScheduleMode;
  hourly_rate?: number;
  shift_flat_rate?: number;
  sales_percent?: number;
  shared_sales_percent?: number;
  rate_type?: RateType;
  planned_earned?: number;
}

interface DraftPlannedEntry {
  draftId: string;
  replacesShiftId?: string;
  payload: PlannedShiftSavePayload;
  previewShift: PlannedShift;
}

interface TeamScheduleTabProps {
  plannedShifts: PlannedShift[];
  currentUser: User | null;
  teamMembers: User[];
  planStats?: PlanStats;
  onlineCount?: number;
  isSuperadmin?: boolean;
  onTakeSwap: (shiftId: string) => Promise<void>;
  onRequestSwap: (shiftId: string, note?: string) => Promise<void>;
  onCancelSwap: (shiftId: string) => Promise<void>;
  onSavePlannedShift: (data: PlannedShiftSavePayload) => Promise<void>;
  onDeletePlannedShift: (shiftId: string) => Promise<void>;
  onCommitWeeklyDraft?: (changes: { additions: PlannedShiftSavePayload[]; deletions: string[] }) => Promise<void>;
  onGeneratePattern?: (data: {
    target_user_id: string;
    pattern: FixedPattern;
    start_date: string;
    day_in_cycle?: number;
    target_month?: string;
    start_time?: string;
    end_time?: string;
  }) => Promise<void>;
  onResetPattern?: (resetData: { month: string; target_user_id?: string }) => Promise<void>;
  onOpenReportModal?: () => void;
  onUpdateWorkplaceScheduleMode?: (mode: ScheduleMode) => Promise<void>;
  onViewingMonthChange?: (monthStr: string) => void;
  teamNotes?: TeamNote[];
  onSaveTeamNote?: (data: {
    date: string;
    time?: string;
    text: string;
    author_id: string;
    author_name: string;
  }) => Promise<void>;
  onDeleteTeamNote?: (noteId: string) => Promise<void>;
}

export const TeamScheduleTab: React.FC<TeamScheduleTabProps> = ({
  plannedShifts,
  currentUser,
  teamMembers,
  planStats,
  onlineCount = 1,
  isSuperadmin = false,
  onTakeSwap,
  onRequestSwap,
  onCancelSwap,
  onSavePlannedShift,
  onDeletePlannedShift,
  onCommitWeeklyDraft,
  onGeneratePattern,
  onResetPattern,
  onOpenReportModal,
  onUpdateWorkplaceScheduleMode,
  onViewingMonthChange,
  teamNotes = [],
  onSaveTeamNote,
  onDeleteTeamNote,
}) => {
  const { lang, locale, t } = useLanguage();
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>(
    currentUser?.schedule_mode || 'weekly'
  );
  const currentCurrencySymbol = getCurrencySymbol(
    isSuperadmin ? teamMembers[0]?.currency || currentUser?.currency : currentUser?.currency
  );

  // Offset for Week View
  const [weekOffset, setWeekOffset] = useState(0);

  // Month navigation for Fixed Month View
  const [monthDate, setMonthDate] = useState<Date>(new Date());

  // Pattern Generator state
  const [selectedPattern, setSelectedPattern] = useState<FixedPattern>(
    currentUser?.fixed_pattern || '2/2'
  );
  const [patternUserId, setPatternUserId] = useState<string>(
    currentUser?.id || (teamMembers[0]?.id ?? '')
  );
  const [patternStartDate, setPatternStartDate] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [dayInCycle, setDayInCycle] = useState<number>(1);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [isGeneratorExpanded, setIsGeneratorExpanded] = useState(false);
  const [approvedToast, setApprovedToast] = useState(false);
  const [exportToast, setExportToast] = useState(false);
  const [scheduleExportModalOpen, setScheduleExportModalOpen] = useState(false);
  const [copiedInviteCode, setCopiedInviteCode] = useState(false);

  // Reset confirmation modal & feedback toast
  const [showResetConfirmModal, setShowResetConfirmModal] = useState(false);
  const [resetToastMessage, setResetToastMessage] = useState<string | null>(null);
  const [swapToastMessage, setSwapToastMessage] = useState<string | null>(null);

  // Swapping loading state
  const [isSwapping, setIsSwapping] = useState<string | null>(null);

  // Weekly draft state (local until "Save & approve weekly schedule" is pressed)
  const [draftAdditions, setDraftAdditions] = useState<DraftPlannedEntry[]>([]);
  const [draftDeletedIds, setDraftDeletedIds] = useState<string[]>([]);
  const [isCommittingWeekly, setIsCommittingWeekly] = useState(false);

  // Helper to determine if a planned shift belongs to current user
  const isUserOwnShift = (shift: PlannedShift, user: User | null): boolean => {
    if (!user || user.is_superadmin) return false;
    if (shift.user_id && shift.user_id === user.id) return true;

    const belongsToOtherMemberId =
      Boolean(shift.user_id) &&
      teamMembers.some((m) => m.id === shift.user_id && m.id !== user.id);
    if (belongsToOtherMemberId) return false;

    const uName = user.username?.trim().toLowerCase();
    const displayName = user.name?.trim().toLowerCase();
    const shiftUidLower = shift.user_id?.trim().toLowerCase();
    const shiftNameLower = shift.user_name?.trim().toLowerCase();

    if (uName && (shiftUidLower === uName || shiftNameLower === uName)) return true;
    if (displayName && shiftNameLower === displayName) return true;
    return false;
  };

  const handleRequestSwapWithFeedback = async (shiftId: string, shiftDate?: string) => {
    try {
      setIsSwapping(shiftId);
      triggerHaptic('success');
      await onRequestSwap(shiftId, t.teamSchedule.defaultSwapNote);
      setSwapToastMessage(
        `${t.teamSchedule.swapAddedPrefix} ${shiftDate ? `${t.teamSchedule.swapAddedOnWord} ${shiftDate} ` : ''}${t.teamSchedule.swapAddedSuffix}`
      );
      setTimeout(() => setSwapToastMessage(null), 3500);
    } catch (err: any) {
      console.error(err);
      setSwapToastMessage(err.message || t.teamSchedule.swapErrorToast);
      setTimeout(() => setSwapToastMessage(null), 3500);
    } finally {
      setIsSwapping(null);
    }
  };

  const handleCancelSwapWithFeedback = async (shiftId: string) => {
    try {
      setIsSwapping(shiftId);
      triggerHaptic('light');
      await onCancelSwap(shiftId);
      setSwapToastMessage(t.teamSchedule.swapCancelledToast);
      setTimeout(() => setSwapToastMessage(null), 3000);
    } catch (err: any) {
      console.error(err);
    } finally {
      setIsSwapping(null);
    }
  };

  const handleTakeSwapWithFeedback = async (shiftId: string) => {
    try {
      setIsSwapping(shiftId);
      triggerHaptic('success');
      try {
        confetti({ particleCount: 35, spread: 60, origin: { y: 0.7 } });
      } catch (e) {}
      await onTakeSwap(shiftId);
      setSwapToastMessage(t.teamSchedule.swapTakenToast);
      setTimeout(() => setSwapToastMessage(null), 3500);
    } catch (err: any) {
      console.error(err);
      setSwapToastMessage(err.message || t.teamSchedule.swapTakeErrorToast);
      setTimeout(() => setSwapToastMessage(null), 3500);
    } finally {
      setIsSwapping(null);
    }
  };

  // Planned shift modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedDateForModal, setSelectedDateForModal] = useState<string>('');
  const [selectedShiftForModal, setSelectedShiftForModal] = useState<PlannedShift | undefined>(undefined);
  const [selectedUserIdForModal, setSelectedUserIdForModal] = useState<string | undefined>(undefined);

  // Selected Day Details Drawer (shared between Weekly & Fixed views)
  const [selectedMonthDate, setSelectedMonthDate] = useState<string | null>(null);
  const [isAddingNoteInDrawer, setIsAddingNoteInDrawer] = useState(false);
  const [noteTimeInput, setNoteTimeInput] = useState('');
  const [noteTextInput, setNoteTextInput] = useState('');
  const [noteAuthorId, setNoteAuthorId] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [noteError, setNoteError] = useState('');
  const [deletingNoteId, setDeletingNoteId] = useState<string | null>(null);

  // Format YYYY-MM month string
  const currentMonthStr = `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, '0')}`;

  useEffect(() => {
    if (currentUser?.schedule_mode) {
      setScheduleMode(currentUser.schedule_mode);
    }
  }, [currentUser?.schedule_mode]);

  // Sync pattern generator user, clear unsaved draft & close day drawer when switching active point
  useEffect(() => {
    setSelectedMonthDate(null);
    setScheduleExportModalOpen(false);
    setIsAddingNoteInDrawer(false);
    setNoteTimeInput('');
    setNoteTextInput('');
    setNoteError('');
    setDraftAdditions([]);
    setDraftDeletedIds([]);
    const hasCurrentInTeam = Boolean(currentUser?.id && teamMembers.some((m) => m.id === currentUser.id));
    if (hasCurrentInTeam && currentUser?.id) {
      setPatternUserId(currentUser.id);
    } else if (teamMembers[0]?.id) {
      setPatternUserId(teamMembers[0].id);
    } else if (currentUser?.id) {
      setPatternUserId(currentUser.id);
    }
  }, [currentUser?.id, currentUser?.workplace_code]);

  useEffect(() => {
    if (
      teamMembers.length > 0 &&
      !teamMembers.some((m) => m.id === patternUserId)
    ) {
      const hasCurrentInTeam = Boolean(currentUser?.id && teamMembers.some((m) => m.id === currentUser.id));
      setPatternUserId(hasCurrentInTeam && currentUser?.id ? currentUser.id : teamMembers[0].id);
    }
  }, [teamMembers, patternUserId, currentUser?.id]);

  // Compute Monday of the week for Week View
  const getMonday = (d: Date) => {
    const date = new Date(d);
    const day = date.getDay();
    const diff = date.getDate() - day + (day === 0 ? -6 : 1);
    return new Date(date.setDate(diff));
  };

  const baseMonday = getMonday(new Date());
  baseMonday.setDate(baseMonday.getDate() + weekOffset * 7);

  const weekDays = Array.from({ length: 7 }).map((_, i) => {
    const d = new Date(baseMonday);
    d.setDate(baseMonday.getDate() + i);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dayNumStr = String(d.getDate()).padStart(2, '0');
    const dateStr = `${y}-${m}-${dayNumStr}`;
    const dayName = t.dates.weekdaysSunFirst[d.getDay()];
    const dayNum = d.getDate();
    return { dateStr, dayName, dayNum, fullDate: d };
  });

  const rangeStart = `${weekDays[0].dayNum} ${t.dates.monthsShort[weekDays[0].fullDate.getMonth()]}`;
  const rangeEnd = `${weekDays[weekDays.length - 1].dayNum} ${t.dates.monthsShort[weekDays[weekDays.length - 1].fullDate.getMonth()]}`;

  const activeWeeklyMonthStr = weekDays[3]?.dateStr.slice(0, 7) || currentMonthStr;
  const activeViewingMonthStr = scheduleMode === 'fixed' ? currentMonthStr : activeWeeklyMonthStr;

  useEffect(() => {
    if (onViewingMonthChange && activeViewingMonthStr) {
      onViewingMonthChange(activeViewingMonthStr);
    }
  }, [activeViewingMonthStr, onViewingMonthChange]);

  // Show ALL point shifts across all employees of the point, merging weekly draft edits/deletions
  const draftDeletedSet = new Set(draftDeletedIds);
  const replacedShiftIdsSet = new Set(
    draftAdditions.map((d) => d.replacesShiftId).filter((id): id is string => Boolean(id))
  );

  const activeWeeklyShifts: PlannedShift[] = [
    ...plannedShifts.filter((ps) => !draftDeletedSet.has(ps.id) && !replacedShiftIdsSet.has(ps.id)),
    ...draftAdditions.map((d) => d.previewShift).filter((ps) => !ps.is_day_off),
  ];
  const activeFixedShifts = plannedShifts;
  const hasWeeklyDraftChanges = draftAdditions.length > 0 || draftDeletedIds.length > 0;

  // Calculate planned earnings for active user (or full team in superadmin mode) on viewing week (Weekly View)
  const viewingWeekDates = new Set(weekDays.map((w) => w.dateStr));
  let userWeekPlannedEarnings = 0;
  let userWeekPlannedHours = 0;

  activeWeeklyShifts.forEach((ps) => {
    if ((isSuperadmin || isUserOwnShift(ps, currentUser)) && viewingWeekDates.has(ps.date) && !ps.is_day_off) {
      userWeekPlannedEarnings += ps.planned_earned || 0;
      userWeekPlannedHours += ps.hours_worked || 0;
    }
  });
  userWeekPlannedHours = Math.round(userWeekPlannedHours * 10) / 10;

  // Calculate planned earnings for active user (or full team in superadmin mode) on viewing month (Fixed View)
  let userMonthPlannedEarnings = 0;
  let userMonthPlannedHours = 0;
  let userMonthPlannedShiftsCount = 0;

  activeFixedShifts.forEach((ps) => {
    if ((isSuperadmin || isUserOwnShift(ps, currentUser)) && ps.date.startsWith(currentMonthStr) && !ps.is_day_off) {
      userMonthPlannedEarnings += ps.planned_earned || 0;
      userMonthPlannedHours += ps.hours_worked || 0;
      userMonthPlannedShiftsCount += 1;
    }
  });
  userMonthPlannedHours = Math.round(userMonthPlannedHours * 10) / 10;

  // Calculate month grid cells for Fixed Month View
  const gridYear = monthDate.getFullYear();
  const gridMonth = monthDate.getMonth();
  const firstDayOfMonth = new Date(gridYear, gridMonth, 1);
  const startDayOfWeek = (firstDayOfMonth.getDay() + 6) % 7; // Mon=0, Sun=6
  const daysInMonth = new Date(gridYear, gridMonth + 1, 0).getDate();
  const prevMonthDays = new Date(gridYear, gridMonth, 0).getDate();

  const toLocalDateStr = (y: number, m: number, d: number) => {
    const target = new Date(y, m, d);
    const targetY = target.getFullYear();
    const targetM = String(target.getMonth() + 1).padStart(2, '0');
    const targetD = String(target.getDate()).padStart(2, '0');
    return `${targetY}-${targetM}-${targetD}`;
  };

  interface MonthCell {
    dayNum: number;
    isCurrentMonth: boolean;
    dateStr: string;
    dayShifts: PlannedShift[];
  }

  const monthCells: MonthCell[] = [];

  // Map fixed planned shifts by date
  const fixedShiftsByDate = new Map<string, PlannedShift[]>();
  activeFixedShifts.forEach((ps) => {
    const existing = fixedShiftsByDate.get(ps.date) || [];
    existing.push(ps);
    fixedShiftsByDate.set(ps.date, existing);
  });

  // Prev month padding
  for (let i = startDayOfWeek - 1; i >= 0; i--) {
    const dayNum = prevMonthDays - i;
    const dateStr = toLocalDateStr(gridYear, gridMonth - 1, dayNum);
    monthCells.push({
      dayNum,
      isCurrentMonth: false,
      dateStr,
      dayShifts: fixedShiftsByDate.get(dateStr) || [],
    });
  }

  // Current month days
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = toLocalDateStr(gridYear, gridMonth, d);
    monthCells.push({
      dayNum: d,
      isCurrentMonth: true,
      dateStr,
      dayShifts: fixedShiftsByDate.get(dateStr) || [],
    });
  }

  // Next month padding
  const remaining = 7 - (monthCells.length % 7);
  if (remaining < 7) {
    for (let d = 1; d <= remaining; d++) {
      const dateStr = toLocalDateStr(gridYear, gridMonth + 1, d);
      monthCells.push({
        dayNum: d,
        isCurrentMonth: false,
        dateStr,
        dayShifts: fixedShiftsByDate.get(dateStr) || [],
      });
    }
  }

  const handleTakeSwap = async (shiftId: string) => {
    try {
      setIsSwapping(shiftId);
      triggerHaptic('medium');
      await onTakeSwap(shiftId);
      confetti({
        particleCount: 40,
        spread: 80,
        origin: { y: 0.6 },
      });
    } catch (e) {
      console.error(e);
    } finally {
      setIsSwapping(null);
    }
  };

  const handleModeChange = async (mode: ScheduleMode) => {
    triggerHaptic('light');
    setScheduleMode(mode);
    if (onUpdateWorkplaceScheduleMode) {
      try {
        await onUpdateWorkplaceScheduleMode(mode);
      } catch (e) {
        console.warn('Mode change note:', e);
      }
    }
  };

  const getShiftEarned = (shift: PlannedShift): number => {
    if (shift.planned_earned !== undefined && shift.planned_earned !== null) {
      return shift.planned_earned;
    }
    const mem = teamMembers.find((u) => u.id === shift.user_id) || (shift.user_id === currentUser?.id ? currentUser : null);
    const rType = shift.rate_type || shift.default_rate_type || (mem as any)?.payment_type || mem?.default_rate_type || 'hourly';
    const norm = normalizeRateType(rType);
    const hours = shift.hours_worked || 0;
    const hourly = shift.hourly_rate ?? mem?.hourly_rate ?? 350;
    const flat = shift.shift_flat_rate ?? (mem as any)?.fixed_rate ?? mem?.shift_flat_rate ?? (norm === 'fixed_shift' ? 1700 : 0);

    if (norm === 'fixed_shift') return Math.round(flat);
    if (norm === 'combined') return Math.round(hours * hourly + flat);
    return Math.round(hours * hourly);
  };

  const handleOpenAddModal = (dateStr: string, existing?: PlannedShift, preselectedUserId?: string) => {
    triggerHaptic('light');
    setSelectedDateForModal(dateStr);
    setSelectedShiftForModal(existing);
    setSelectedUserIdForModal(preselectedUserId);
    setModalOpen(true);
  };

  const resolveDefaultNoteAuthorId = (): string => {
    if (!isSuperadmin && currentUser?.id) return currentUser.id;
    return teamMembers[0]?.id || currentUser?.id || '';
  };

  const openDayDrawer = (dateStr: string, startWithNote = false) => {
    triggerHaptic('light');
    setSelectedMonthDate(dateStr);
    setIsAddingNoteInDrawer(startWithNote);
    setNoteTimeInput('');
    setNoteTextInput('');
    setNoteError('');
    setNoteAuthorId(resolveDefaultNoteAuthorId());
  };

  const handleSaveDrawerNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMonthDate || !onSaveTeamNote) return;
    const cleanText = noteTextInput.trim();
    if (!cleanText) {
      setNoteError(t.teamSchedule.noteEmptyTextError);
      triggerHaptic('error');
      return;
    }

    const authorObj =
      teamMembers.find((m) => m.id === noteAuthorId) ||
      (currentUser && currentUser.id === noteAuthorId ? currentUser : null) ||
      (!isSuperadmin ? currentUser : null) ||
      teamMembers[0] ||
      currentUser;
    const authorName =
      authorObj?.name?.trim() ||
      authorObj?.username?.trim() ||
      (isSuperadmin ? t.auth.superadminTitle : t.common.employee);

    try {
      setIsSavingNote(true);
      setNoteError('');
      triggerHaptic('medium');
      await onSaveTeamNote({
        date: selectedMonthDate,
        time: noteTimeInput.trim() || undefined,
        text: cleanText,
        author_id: authorObj?.id || noteAuthorId || '',
        author_name: authorName,
      });
      setNoteTimeInput('');
      setNoteTextInput('');
      setIsAddingNoteInDrawer(false);
      triggerHaptic('success');
      setResetToastMessage(t.teamSchedule.noteSavedToast);
      setTimeout(() => setResetToastMessage(null), 2800);
    } catch (err: any) {
      triggerHaptic('error');
      setNoteError(err?.message || t.teamSchedule.noteErrorToast);
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleDeleteDrawerNote = async (noteId: string) => {
    if (!onDeleteTeamNote || deletingNoteId) return;
    try {
      setDeletingNoteId(noteId);
      triggerHaptic('warning');
      await onDeleteTeamNote(noteId);
      setResetToastMessage(t.teamSchedule.noteDeletedToast);
      setTimeout(() => setResetToastMessage(null), 2600);
    } catch (err: any) {
      triggerHaptic('error');
      setSwapToastMessage(err?.message || t.teamSchedule.noteErrorToast);
      setTimeout(() => setSwapToastMessage(null), 3500);
    } finally {
      setDeletingNoteId(null);
    }
  };

  const computeDurationHours = (start: string, end: string): number => {
    const [sH = 0, sM = 0] = (start || '12:00').split(':').map(Number);
    const [eH = 0, eM = 0] = (end || '00:00').split(':').map(Number);
    const startMin = sH * 60 + sM;
    let endMin = eH * 60 + eM;
    if (endMin <= startMin) endMin += 24 * 60;
    return Number(((endMin - startMin) / 60).toFixed(2));
  };

  const handleMarkOrRemoveWeeklyShift = (shiftId: string) => {
    const draftMatch = draftAdditions.find((d) => d.draftId === shiftId);
    const dbMatch = plannedShifts.find((ps) => ps.id === shiftId);
    const targetShift = draftMatch?.previewShift || dbMatch;

    if (!isSuperadmin && (!targetShift || !isUserOwnShift(targetShift, currentUser))) {
      triggerHaptic('error');
      setSwapToastMessage(t.teamSchedule.cannotDeleteOthersShift);
      setTimeout(() => setSwapToastMessage(null), 3500);
      return;
    }

    triggerHaptic('warning');
    if (shiftId.startsWith('draft-')) {
      setDraftAdditions((prev) => prev.filter((d) => d.draftId !== shiftId));
      if (draftMatch?.replacesShiftId) {
        const origId = draftMatch.replacesShiftId;
        const origShift = plannedShifts.find((ps) => ps.id === origId);
        if (isSuperadmin || (origShift && isUserOwnShift(origShift, currentUser))) {
          setDraftDeletedIds((prev) => (prev.includes(origId) ? prev : [...prev, origId]));
        }
      }
      return;
    }
    setDraftDeletedIds((prev) => (prev.includes(shiftId) ? prev : [...prev, shiftId]));
  };

  const handleUndoDeleteWeeklyShift = (shiftId: string) => {
    triggerHaptic('light');
    setDraftDeletedIds((prev) => prev.filter((id) => id !== shiftId));
  };

  const handleRevertDraftEdit = (draftId: string) => {
    triggerHaptic('light');
    setDraftAdditions((prev) => prev.filter((d) => d.draftId !== draftId));
  };

  const handleDiscardAllWeeklyDraft = () => {
    triggerHaptic('light');
    setDraftAdditions([]);
    setDraftDeletedIds([]);
  };

  const handleSaveModalShift = async (data: PlannedShiftSavePayload) => {
    if (scheduleMode === 'weekly') {
      const targetMember =
        teamMembers.find((m) => m.id === data.target_user_id || m.username === data.target_user_id) ||
        (currentUser && (currentUser.id === data.target_user_id || currentUser.username === data.target_user_id)
          ? currentUser
          : undefined);

      const matchesTargetMember = (ps: PlannedShift): boolean => {
        if (ps.user_id === data.target_user_id) return true;
        if (targetMember) {
          if (ps.user_id === targetMember.id || ps.user_id === targetMember.username) return true;
          if (targetMember.username && ps.user_name?.toLowerCase() === targetMember.username.toLowerCase()) return true;
          if (targetMember.name && ps.user_name?.toLowerCase() === targetMember.name.toLowerCase()) return true;
        }
        return false;
      };

      if (data.is_day_off === 1) {
        const matchingDb =
          (selectedShiftForModal && !selectedShiftForModal.id.startsWith('draft-')
            ? plannedShifts.find((ps) => ps.id === selectedShiftForModal.id)
            : undefined) ||
          plannedShifts.find((ps) => ps.date === data.date && matchesTargetMember(ps));

        if (!isSuperadmin) {
          if (selectedShiftForModal && !isUserOwnShift(selectedShiftForModal, currentUser)) {
            throw new Error(t.teamSchedule.cannotDeleteOthersShift);
          }
          if (matchingDb && !isUserOwnShift(matchingDb, currentUser)) {
            throw new Error(t.teamSchedule.cannotDeleteOthersShift);
          }
        }

        // Remove any unsaved draft for this shift/user+date and mark matching DB shift for deletion
        setDraftAdditions((prev) =>
          prev.filter(
            (d) =>
              d.draftId !== selectedShiftForModal?.id &&
              !(d.previewShift.date === data.date && matchesTargetMember(d.previewShift))
          )
        );
        if (matchingDb) {
          setDraftDeletedIds((prev) => (prev.includes(matchingDb.id) ? prev : [...prev, matchingDb.id]));
        }
        return;
      }

      const existingDraftFromSelection = selectedShiftForModal?.id.startsWith('draft-')
        ? draftAdditions.find((d) => d.draftId === selectedShiftForModal.id)
        : undefined;
      const existingDraftSameSlot = draftAdditions.find(
        (d) => d.previewShift.date === data.date && matchesTargetMember(d.previewShift)
      );
      const targetDraftToUpdate = existingDraftFromSelection || existingDraftSameSlot;

      const selectedDbShift =
        selectedShiftForModal && !selectedShiftForModal.id.startsWith('draft-')
          ? plannedShifts.find((ps) => ps.id === selectedShiftForModal.id)
          : undefined;
      const sameSlotDbShift = plannedShifts.find(
        (ps) => ps.date === data.date && matchesTargetMember(ps)
      );

      const replacesShiftId =
        targetDraftToUpdate?.replacesShiftId ||
        selectedDbShift?.id ||
        sameSlotDbShift?.id;

      const draftId =
        targetDraftToUpdate?.draftId ||
        `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      const hoursWorked = computeDurationHours(data.start_time, data.end_time);
      const resolvedRateType = data.rate_type || targetMember?.default_rate_type || 'hourly';
      const resolvedHourly = data.hourly_rate ?? targetMember?.hourly_rate ?? currentUser?.hourly_rate ?? 350;
      const resolvedFlat = data.shift_flat_rate ?? targetMember?.shift_flat_rate ?? 0;
      const resolvedSalesPct = data.sales_percent ?? targetMember?.sales_percent ?? 0;
      const resolvedSharedPct = data.shared_sales_percent ?? targetMember?.shared_sales_percent ?? 0;

      const previewShift: PlannedShift = {
        id: draftId,
        user_id: targetMember?.id || data.target_user_id,
        workplace_id: currentUser?.workplace_id || currentUser?.workplace_code || '',
        workplace_code: currentUser?.workplace_code,
        workplace_name: currentUser?.workplace_name,
        currency: targetMember?.currency || currentUser?.currency,
        date: data.date,
        is_day_off: 0,
        start_time: data.start_time || '12:00',
        end_time: data.end_time || '00:00',
        hours_worked: hoursWorked,
        planned_earned: data.planned_earned ?? Math.round(hoursWorked * resolvedHourly),
        swap_status: 'none',
        comment: data.comment,
        user_name: targetMember?.name || targetMember?.username || t.common.employee,
        role_title: targetMember?.role_title || t.teamSchedule.shiftFallback,
        default_rate_type: resolvedRateType,
        rate_type: resolvedRateType,
        hourly_rate: resolvedHourly,
        shift_flat_rate: resolvedFlat,
        sales_percent: resolvedSalesPct,
        shared_sales_percent: resolvedSharedPct,
        schedule_type: 'weekly',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const nextEntry: DraftPlannedEntry = {
        draftId,
        replacesShiftId,
        payload: { ...data, schedule_type: 'weekly' },
        previewShift,
      };

      if (replacesShiftId) {
        setDraftDeletedIds((prev) => prev.filter((id) => id !== replacesShiftId));
      }

      setDraftAdditions((prev) => {
        const filtered = prev.filter(
          (d) =>
            d.draftId !== draftId &&
            !(replacesShiftId && d.replacesShiftId === replacesShiftId)
        );
        return [...filtered, nextEntry];
      });
      return;
    }

    await onSavePlannedShift({
      ...data,
      schedule_type: scheduleMode,
    });
  };

  const handleModalDeleteShift = async (shiftId: string) => {
    const draftMatch = draftAdditions.find((d) => d.draftId === shiftId);
    const dbMatch = plannedShifts.find((ps) => ps.id === shiftId);
    const targetShift = draftMatch?.previewShift || dbMatch;
    if (!isSuperadmin && (!targetShift || !isUserOwnShift(targetShift, currentUser))) {
      throw new Error(t.teamSchedule.cannotDeleteOthersShift);
    }

    if (scheduleMode === 'weekly') {
      handleMarkOrRemoveWeeklyShift(shiftId);
      return;
    }
    await onDeletePlannedShift(shiftId);
  };

  const handleApproveWeeklySchedule = async () => {
    if (!hasWeeklyDraftChanges) {
      triggerHaptic('success');
      confetti({
        particleCount: 50,
        spread: 90,
        origin: { y: 0.6 },
      });
      setApprovedToast(true);
      setTimeout(() => setApprovedToast(false), 3500);
      return;
    }

    try {
      setIsCommittingWeekly(true);
      triggerHaptic('medium');

      const deletionsSet = new Set<string>(draftDeletedIds);
      draftAdditions.forEach((entry) => {
        if (!entry.replacesShiftId) return;
        const origDb = plannedShifts.find((ps) => ps.id === entry.replacesShiftId);
        if (!origDb) return;
        const canDeleteOrig = isSuperadmin || isUserOwnShift(origDb, currentUser);
        if (!canDeleteOrig) return;

        const targetMem = teamMembers.find(
          (m) => m.id === entry.payload.target_user_id || m.username === entry.payload.target_user_id
        );
        const sameEmployee =
          origDb.user_id === entry.payload.target_user_id ||
          (targetMem && (origDb.user_id === targetMem.id || origDb.user_id === targetMem.username));
        const sameDate = origDb.date === entry.payload.date;
        if (origDb.is_confirmed_fact || !sameEmployee || !sameDate) {
          deletionsSet.add(entry.replacesShiftId);
        }
      });

      const deletions = Array.from(deletionsSet).filter((delId) => {
        if (isSuperadmin) return true;
        const origShift = plannedShifts.find((ps) => ps.id === delId);
        return Boolean(origShift && isUserOwnShift(origShift, currentUser));
      });
      const additions = draftAdditions.map((d) => d.payload);

      if (onCommitWeeklyDraft) {
        await onCommitWeeklyDraft({ additions, deletions });
      } else {
        for (const delId of deletions) {
          await onDeletePlannedShift(delId);
        }
        for (const addPayload of additions) {
          await onSavePlannedShift(addPayload);
        }
      }

      setDraftAdditions([]);
      setDraftDeletedIds([]);
      triggerHaptic('success');
      confetti({
        particleCount: 50,
        spread: 90,
        origin: { y: 0.6 },
      });
      setApprovedToast(true);
      setTimeout(() => setApprovedToast(false), 3500);
    } catch (err: any) {
      console.error('Commit weekly draft error:', err);
      triggerHaptic('error');
      setSwapToastMessage(err?.message || t.teamSchedule.weeklyCommitErrorToast);
      setTimeout(() => setSwapToastMessage(null), 5000);
    } finally {
      setIsCommittingWeekly(false);
    }
  };

  const handleExportTeamSchedule = (exportFormat: 'excel' | 'csv' = 'excel') => {
    triggerHaptic('medium');

    const workplaceCode = currentUser?.workplace_code || 'CHASPIK';
    const workplaceName = currentUser?.workplace_name || t.common.point;

    let periodLabel = '';
    let targetShifts: PlannedShift[] = [];

    if (scheduleMode === 'weekly') {
      const startDay = weekDays[0];
      const endDay = weekDays[6];
      const startStr = `${String(startDay.dayNum).padStart(2, '0')}.${String(startDay.fullDate.getMonth() + 1).padStart(2, '0')}.${startDay.fullDate.getFullYear()}`;
      const endStr = `${String(endDay.dayNum).padStart(2, '0')}.${String(endDay.fullDate.getMonth() + 1).padStart(2, '0')}.${endDay.fullDate.getFullYear()}`;
      periodLabel = `${startStr} – ${endStr} (${t.teamSchedule.exportPeriodWeekTag})`;

      const viewingDates = new Set(weekDays.map((w) => w.dateStr));
      targetShifts = activeWeeklyShifts.filter(
        (s) => viewingDates.has(s.date) && !s.is_day_off
      );
    } else {
      periodLabel = `${t.dates.monthsNominative[monthDate.getMonth()]} ${monthDate.getFullYear()} (${t.teamSchedule.exportPeriodMonthTag})`;
      targetShifts = activeFixedShifts.filter(
        (s) => s.date.startsWith(currentMonthStr) && !s.is_day_off
      );
    }

    // Sort shifts: date ASC, then start_time ASC, then employee name
    targetShifts.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      if (a.start_time !== b.start_time) return a.start_time.localeCompare(b.start_time);
      const memA = teamMembers.find((m) => m.id === a.user_id || (m.username && m.username.toLowerCase() === (a.user_name || '').toLowerCase()));
      const memB = teamMembers.find((m) => m.id === b.user_id || (m.username && m.username.toLowerCase() === (b.user_name || '').toLowerCase()));
      const nameA = memA?.name || a.user_name || '';
      const nameB = memB?.name || b.user_name || '';
      return nameA.localeCompare(nameB);
    });

    const getDayOfWeekName = (dateStr: string) => {
      const parts = dateStr.split('-').map(Number);
      if (parts.length === 3) {
        const dt = new Date(parts[0], parts[1] - 1, parts[2]);
        return t.dates.weekdaysFullSunFirst[dt.getDay()] || '';
      }
      return '';
    };

    const formatRuDate = (dateStr: string) => {
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        return `${parts[2]}.${parts[1]}.${parts[0]}`;
      }
      return dateStr;
    };

    const escapeCsv = (val: string | number | undefined | null) => {
      if (val === undefined || val === null) return '';
      const str = String(val).trim();
      if (str.includes(';') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    let totalPlannedHours = 0;
    const csvDataRows: string[] = [];
    const excelRowsData: any[][] = [];

    targetShifts.forEach((s) => {
      const member = teamMembers.find(
        (m) => m.id === s.user_id || (m.username && m.username.toLowerCase() === (s.user_id || '').toLowerCase()) || (m.username && m.username.toLowerCase() === (s.user_name || '').toLowerCase())
      );
      const isCurrent = !!(currentUser && (currentUser.id === s.user_id || currentUser.username === s.user_id || currentUser.username === s.user_name));

      const employeeName = member?.name || (isCurrent ? currentUser?.name : undefined) || s.user_name || t.common.employee;
      const roleTitle = member?.role_title || (isCurrent ? currentUser?.role_title : undefined) || s.role_title || t.common.employee;
      const timeRange = `${s.start_time || '12:00'} – ${s.end_time || '00:00'}`;

      let hours = s.hours_worked;
      if (hours === undefined || hours === null) {
        const [sH = 0, sM = 0] = (s.start_time || '12:00').split(':').map(Number);
        let [eH = 0, eM = 0] = (s.end_time || '00:00').split(':').map(Number);
        let startMin = sH * 60 + sM;
        let endMin = eH * 60 + eM;
        if (endMin <= startMin) endMin += 24 * 60;
        hours = Math.round(((endMin - startMin) / 60) * 10) / 10;
      }

      totalPlannedHours += hours;
      const roundedHours = Math.round(hours * 10) / 10;
      const formattedHours = lang === 'en' ? String(roundedHours) : String(roundedHours).replace('.', ',');
      const dateFormatted = formatRuDate(s.date);
      const dayName = getDayOfWeekName(s.date);

      // CSV row
      csvDataRows.push(
        [
          escapeCsv(dateFormatted),
          escapeCsv(dayName),
          escapeCsv(employeeName),
          escapeCsv(roleTitle),
          escapeCsv(timeRange),
          escapeCsv(formattedHours),
        ].join(';')
      );

      // Binary Excel row (stores hours as numeric float so Excel formulas work)
      excelRowsData.push([
        dateFormatted,
        dayName,
        employeeName,
        roleTitle,
        timeRange,
        roundedHours,
      ]);
    });

    const roundedTotalHours = Math.round(totalPlannedHours * 10) / 10;
    const formattedTotalHours = lang === 'en' ? String(roundedTotalHours) : String(roundedTotalHours).replace('.', ',');
    const safeCode = workplaceCode.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    const safePeriod =
      scheduleMode === 'weekly'
        ? `week_${weekDays[0].dateStr}_${weekDays[6].dateStr}`
        : `month_${currentMonthStr}`;

    if (exportFormat === 'csv') {
      // Standard CSV format with UTF-8 BOM
      const csvLines: string[] = [
        t.teamSchedule.exportHeading,
        `${t.teamSchedule.exportColPointCode};${escapeCsv(workplaceCode)}`,
        `${t.teamSchedule.exportColPoint};${escapeCsv(workplaceName)}`,
        `${t.teamSchedule.exportColPeriod};${escapeCsv(periodLabel)}`,
        '',
        [
          t.teamSchedule.exportColDate,
          t.teamSchedule.exportColWeekday,
          t.teamSchedule.exportColEmployee,
          t.teamSchedule.exportColRole,
          t.teamSchedule.exportColTimeRange,
          t.teamSchedule.exportColPlanHours,
        ].join(';'),
        ...csvDataRows,
        `${t.teamSchedule.exportTotalHoursRow};;;;;${escapeCsv(formattedTotalHours)}`,
      ];

      const csvContent = csvLines.join('\r\n');
      const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `team_schedule_${safeCode}_${safePeriod}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } else {
      // Genuine OpenXML binary .xlsx workbook created with SheetJS
      const wb = XLSX.utils.book_new();

      const wsAoa: any[][] = [
        [t.teamSchedule.exportHeadingXlsx, '', '', '', '', ''],
        [t.teamSchedule.exportColPointCode, workplaceCode, '', '', '', ''],
        [t.teamSchedule.exportColPoint, workplaceName, '', '', '', ''],
        [t.teamSchedule.exportColPeriod, periodLabel, '', '', '', ''],
        [],
        [
          t.teamSchedule.exportColDate,
          t.teamSchedule.exportColWeekday,
          t.teamSchedule.exportColEmployee,
          t.teamSchedule.exportColRole,
          t.teamSchedule.exportColTimeRange,
          t.teamSchedule.exportColPlanHours,
        ],
        ...excelRowsData,
        [t.teamSchedule.exportTotalHoursRow, '', '', '', '', roundedTotalHours],
      ];

      const ws = XLSX.utils.aoa_to_sheet(wsAoa);

      // Set explicit column widths for perfect readability in all office suites
      ws['!cols'] = [
        { wch: 14 },
        { wch: 16 },
        { wch: 26 },
        { wch: 22 },
        { wch: 24 },
        { wch: 16 },
      ];

      // Merge header title and total label
      const totalRowIdx = wsAoa.length - 1;
      ws['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 5 } },
        { s: { r: totalRowIdx, c: 0 }, e: { r: totalRowIdx, c: 4 } },
      ];

      XLSX.utils.book_append_sheet(wb, ws, t.teamSchedule.exportSheetSchedule);

      const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([wbout], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `team_schedule_${safeCode}_${safePeriod}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }

    setExportToast(true);
    setTimeout(() => setExportToast(false), 3000);
  };

  const handleGeneratePatternSubmit = async () => {
    if (!onGeneratePattern) return;
    try {
      setIsGenerating(true);
      triggerHaptic('medium');
      await onGeneratePattern({
        target_user_id: patternUserId,
        pattern: selectedPattern,
        start_date: patternStartDate,
        day_in_cycle: dayInCycle,
        target_month: currentMonthStr,
        start_time: '12:00',
        end_time: '00:00',
      });
      confetti({
        particleCount: 35,
        spread: 70,
        origin: { y: 0.7 },
      });
    } catch (err: any) {
      console.error(err);
      triggerHaptic('error');
      setSwapToastMessage(err?.message || t.teamSchedule.genErrorToast);
      setTimeout(() => setSwapToastMessage(null), 4500);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleOpenResetConfirm = () => {
    triggerHaptic('light');
    setShowResetConfirmModal(true);
  };

  const handleConfirmResetMonthGrid = async () => {
    if (!onResetPattern) return;
    try {
      setIsResetting(true);
      triggerHaptic('warning');
      setShowResetConfirmModal(false);
      await onResetPattern({
        month: currentMonthStr,
        target_user_id: patternUserId || currentUser?.id,
      });
      const monthName = t.dates.monthsNominative[monthDate.getMonth()] || currentMonthStr;
      setResetToastMessage(`${t.teamSchedule.resetDonePrefix} ${monthName} ${t.teamSchedule.resetDoneSuffix}`);
      setTimeout(() => setResetToastMessage(null), 3500);
    } catch (err: any) {
      console.error(err);
      triggerHaptic('error');
      setSwapToastMessage(err?.message || t.teamSchedule.resetErrorToast);
      setTimeout(() => setSwapToastMessage(null), 4500);
    } finally {
      setIsResetting(false);
    }
  };

  const getCycleOptions = () => {
    const workLabel = (n: number) =>
      lang === 'en' ? `${n} ${t.teamSchedule.genDayWorkOrdinal}` : `${n}${t.teamSchedule.genDayWorkOrdinal}`;
    const offLabel = (n: number) =>
      lang === 'en' ? `${n} ${t.teamSchedule.genDayOffOrdinal}` : `${n}${t.teamSchedule.genDayOffOrdinal}`;

    if (selectedPattern === '2/2') {
      return [
        { value: 1, label: workLabel(1) },
        { value: 2, label: workLabel(2) },
        { value: 3, label: offLabel(1) },
        { value: 4, label: offLabel(2) },
      ];
    }
    if (selectedPattern === '3/3') {
      return [
        { value: 1, label: workLabel(1) },
        { value: 2, label: workLabel(2) },
        { value: 3, label: workLabel(3) },
        { value: 4, label: offLabel(1) },
        { value: 5, label: offLabel(2) },
        { value: 6, label: offLabel(3) },
      ];
    }
    return [
      { value: 1, label: t.teamSchedule.genMonFriLabel }
    ];
  };

  const notesByDate = new Map<string, TeamNote[]>();
  teamNotes.forEach((note) => {
    const existing = notesByDate.get(note.date) || [];
    existing.push(note);
    notesByDate.set(note.date, existing);
  });

  const selectedMonthDayShifts = selectedMonthDate
    ? (scheduleMode === 'weekly'
        ? activeWeeklyShifts.filter((s) => s.date === selectedMonthDate && !s.is_day_off)
        : (fixedShiftsByDate.get(selectedMonthDate) || []).filter((s) => !s.is_day_off))
    : [];
  const selectedDayNotes = selectedMonthDate ? notesByDate.get(selectedMonthDate) || [] : [];

  return (
    <div className="px-4 py-3 pb-24 space-y-4">
      {/* Header */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-extrabold text-gray-900 dark:text-white font-sans flex items-center gap-1.5">
              <span>{t.teamSchedule.title}</span>
            </h2>
            <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 border border-blue-300 dark:border-blue-800">
              {t.calendar.planBadge}
            </span>
          </div>
        </div>

        {/* Export Toast Notification */}
        {exportToast && (
          <div className="p-2.5 rounded-xl bg-emerald-500 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-md animate-in fade-in duration-200">
            <CheckCircle2 className="w-4 h-4" />
            <span>{t.teamSchedule.exportSuccessToast}</span>
          </div>
        )}
      </div>

      {/* Major Mode Switcher Bar */}
      <div className="bg-gray-200 dark:bg-neutral-800 p-1 rounded-2xl flex text-xs font-extrabold shadow-inner">
        <button
          onClick={() => handleModeChange('weekly')}
          className={`flex-1 py-2.5 px-3 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
            scheduleMode === 'weekly'
              ? 'bg-blue-600 text-white shadow-md scale-[1.01]'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
          }`}
        >
          <span>{t.teamSchedule.modeWeekly}</span>
        </button>

        <button
          onClick={() => handleModeChange('fixed')}
          className={`flex-1 py-2.5 px-3 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
            scheduleMode === 'fixed'
              ? 'bg-blue-600 text-white shadow-md scale-[1.01]'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
          }`}
        >
          <span>{t.teamSchedule.modeFixed}</span>
        </button>
      </div>

      {/* Compact Current Point Card with Invite Code */}
      {currentUser?.workplace_code && (
        <div className="p-3 rounded-2xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/50 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-bold text-teal-900 dark:text-teal-200 flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 flex-shrink-0" />
                <span className="truncate">{currentUser.workplace_name || t.teamSchedule.inviteBannerTitle}</span>
              </div>
              <div className="text-[11px] text-teal-700 dark:text-teal-300 mt-0.5">
                {t.teamSchedule.inviteBannerSub} <b className="font-mono">{currentUser.workplace_code}</b>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  navigator.clipboard.writeText(
                    `${t.teamSchedule.copyInviteMsg} ${currentUser.workplace_code}`
                  );
                  setCopiedInviteCode(true);
                  setTimeout(() => setCopiedInviteCode(false), 2000);
                }}
                className="px-2.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-semibold text-[11px] transition shadow-xs cursor-pointer inline-flex items-center gap-1"
              >
                {copiedInviteCode ? (
                  <>
                    <Check className="w-3 h-3" />
                    <span>{t.common.copied}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>{t.teamSchedule.copyInviteBtn}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODE 1: WEEKLY LIST VIEW */}
      {/* ========================================================================= */}
      {scheduleMode === 'weekly' ? (
        <div key="schedule-weekly-view" className="space-y-4">
          {/* Planned Income Summary Banner (Weekly) — clickable to export schedule */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setScheduleExportModalOpen(true);
            }}
            title={t.teamSchedule.exportModalTapHint}
            aria-label={t.teamSchedule.exportModalTapHint}
            className="w-full text-left p-3.5 rounded-2xl bg-blue-50/90 dark:bg-blue-950/40 hover:bg-blue-100/80 dark:hover:bg-blue-900/50 active:bg-blue-200/70 dark:active:bg-blue-900/70 active:scale-[0.99] border border-blue-200 dark:border-blue-800/50 hover:border-blue-300 dark:hover:border-blue-600/70 flex items-center justify-between gap-2.5 shadow-xs transition cursor-pointer group"
          >
            <div className="min-w-0">
              <div className="text-xs text-blue-800 dark:text-blue-300 font-bold flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-blue-500 flex-shrink-0" />
                <span className="truncate">
                  {isSuperadmin ? t.teamSchedule.weekPointPlanTitle : t.teamSchedule.weekPlanSalaryTitle}
                </span>
              </div>
              <div className="text-xs text-blue-600 dark:text-blue-400 mt-0.5 truncate">
                {userWeekPlannedHours}{t.common.hoursShort} {t.teamSchedule.hoursScheduledSuffix}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              <div className="text-right">
                <span className="text-base font-extrabold text-blue-700 dark:text-blue-300 font-mono whitespace-nowrap">
                  ~ {userWeekPlannedEarnings.toLocaleString(locale)} {currentCurrencySymbol}
                </span>
                <span className="text-[10px] text-blue-500 block font-medium">
                  {t.teamSchedule.doesNotAffectBalance}
                </span>
              </div>
              <FileDown className="w-4 h-4 text-blue-500/80 dark:text-blue-400/80 group-hover:text-blue-600 dark:group-hover:text-blue-200 flex-shrink-0 transition" />
            </div>
          </button>

          {/* Toast Notification when Weekly schedule approved */}
          {approvedToast && (
            <div className="p-3 rounded-xl bg-emerald-500 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-lg animate-in fade-in duration-200">
              <CheckCircle2 className="w-4 h-4" />
              <span>{t.teamSchedule.weeklyApprovedToast}</span>
            </div>
          )}

          {/* Week Pager */}
          <div className="flex items-center justify-between bg-white dark:bg-neutral-900 px-4 py-2.5 rounded-2xl border border-gray-100 dark:border-neutral-800 shadow-sm">
            <button
              onClick={() => {
                triggerHaptic('light');
                setWeekOffset((prev) => prev - 1);
              }}
              className="p-1.5 rounded-xl text-gray-500 hover:bg-gray-100 dark:hover:bg-neutral-800 transition"
              title={t.teamSchedule.prevWeekTitle}
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <div className="text-center">
              <div className="text-sm font-bold text-gray-900 dark:text-gray-100 font-sans">
                {rangeStart} – {rangeEnd}
              </div>
              <div className="text-[11px] text-gray-400">
                {weekOffset === 0
                  ? t.teamSchedule.currentWeekLabel
                  : `${weekOffset > 0 ? `+${weekOffset}` : weekOffset} ${t.teamSchedule.weekUnit}`}
              </div>
            </div>

            <button
              onClick={() => {
                triggerHaptic('light');
                setWeekOffset((prev) => prev + 1);
              }}
              className="p-1.5 rounded-xl text-gray-500 hover:bg-gray-100 dark:hover:bg-neutral-800 transition"
              title={t.teamSchedule.nextWeekTitle}
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {/* Day Cards list */}
          <div className="space-y-3">
            {weekDays.map((day) => {
              type WeeklyCardItem = {
                shift: PlannedShift;
                draftStatus: 'clean' | 'new' | 'edited' | 'pending_delete';
                draftId?: string;
              };

              const dayCardItems: WeeklyCardItem[] = [];
              plannedShifts.forEach((ps) => {
                if (ps.date !== day.dateStr || ps.is_day_off) return;
                if (replacedShiftIdsSet.has(ps.id)) return;
                dayCardItems.push({
                  shift: ps,
                  draftStatus: draftDeletedSet.has(ps.id) ? 'pending_delete' : 'clean',
                });
              });

              draftAdditions.forEach((entry) => {
                if (entry.previewShift.date !== day.dateStr || entry.previewShift.is_day_off) return;
                dayCardItems.push({
                  shift: entry.previewShift,
                  draftStatus: entry.replacesShiftId ? 'edited' : 'new',
                  draftId: entry.draftId,
                });
              });

              const activeItems = dayCardItems.filter((item) => item.draftStatus !== 'pending_delete');
              const hasSwapSeeking = activeItems.some((item) => item.shift.swap_status === 'seeking_swap');
              const isCurrentUserWorking = activeItems.some((item) => isUserOwnShift(item.shift, currentUser));
              const dayNotes = notesByDate.get(day.dateStr) || [];
              const hasNotes = dayNotes.length > 0;

              return (
                <div
                  key={day.dateStr}
                  className={`rounded-2xl p-4 border transition-all ${
                    hasSwapSeeking
                      ? 'bg-amber-950/20 border-amber-500/50 dark:bg-amber-950/30'
                      : hasNotes
                      ? 'bg-teal-50/40 dark:bg-teal-950/20 border-teal-300/70 dark:border-teal-600/50 shadow-sm'
                      : 'bg-white dark:bg-neutral-900 border-gray-100 dark:border-neutral-800 shadow-sm'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-gray-100 dark:border-neutral-800/60 mb-2.5">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <button
                        type="button"
                        onClick={() => openDayDrawer(day.dateStr)}
                        className="text-sm font-extrabold text-gray-900 dark:text-gray-100 font-sans hover:text-blue-600 dark:hover:text-blue-400 transition cursor-pointer text-left"
                      >
                        {day.dayName}, {day.dayNum}
                      </button>
                      {isCurrentUserWorking && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-300 dark:border-blue-800">
                          {t.teamSchedule.myPlannedShiftBadge}
                        </span>
                      )}
                      {hasNotes && (
                        <button
                          type="button"
                          onClick={() => openDayDrawer(day.dateStr)}
                          className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300 border border-teal-300 dark:border-teal-700/70 inline-flex items-center gap-1 cursor-pointer hover:bg-teal-200/70 dark:hover:bg-teal-900/70 transition"
                        >
                          <StickyNote className="w-3 h-3" />
                          <span>
                            {t.teamSchedule.notesBadgeLabel} · {dayNotes.length}
                          </span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => openDayDrawer(day.dateStr)}
                      className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white rounded-xl text-xs font-bold flex items-center gap-1 transition shadow-xs cursor-pointer flex-shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" /> {t.teamSchedule.addBtn}
                    </button>
                  </div>

                  {hasNotes && (
                    <div
                      onClick={() => openDayDrawer(day.dateStr)}
                      className="mb-2.5 px-2.5 py-2 rounded-xl bg-teal-50/80 dark:bg-teal-950/35 border border-teal-200/80 dark:border-teal-800/50 space-y-1.5 cursor-pointer hover:bg-teal-100/60 dark:hover:bg-teal-950/50 transition"
                    >
                      {dayNotes.map((note) => (
                        <div key={note.id} className="flex items-start justify-between gap-2 text-xs leading-snug">
                          <div className="flex items-start gap-1.5 min-w-0">
                            <StickyNote className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 flex-shrink-0 mt-0.5" />
                            <div className="min-w-0 text-gray-800 dark:text-gray-100 break-words">
                              {note.time && (
                                <span className="font-mono font-bold text-teal-700 dark:text-teal-300 mr-1">
                                  {note.time} —
                                </span>
                              )}
                              <span className="font-medium">{note.text}</span>
                            </div>
                          </div>
                          <span className="text-[10px] font-bold text-teal-700 dark:text-teal-300 bg-white/80 dark:bg-neutral-900/80 px-1.5 py-0.5 rounded-md border border-teal-200/70 dark:border-teal-800/60 flex-shrink-0 max-w-[110px] truncate">
                            {note.author_name}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {dayCardItems.length > 0 ? (
                    <div className="space-y-2">
                      {dayCardItems.map(({ shift, draftStatus, draftId }) => {
                        const isOwn = isUserOwnShift(shift, currentUser);
                        const isSwap = shift.swap_status === 'seeking_swap';
                        const isPendingDelete = draftStatus === 'pending_delete';
                        const isDraftItem = draftStatus === 'new' || draftStatus === 'edited';

                        return (
                          <div
                            key={shift.id}
                            className={`p-2.5 rounded-xl transition ${
                              isPendingDelete
                                ? 'bg-rose-50/70 dark:bg-rose-950/30 border border-dashed border-rose-300 dark:border-rose-700/70 opacity-75'
                                : isDraftItem
                                ? 'bg-indigo-50/80 dark:bg-indigo-950/30 border border-dashed border-indigo-300 dark:border-indigo-700/70 cursor-pointer'
                                : isSwap
                                ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 cursor-pointer'
                                : isOwn
                                ? 'bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800/40 cursor-pointer'
                                : 'bg-gray-50 dark:bg-neutral-800/50 cursor-pointer'
                            }`}
                            onClick={() => {
                              if (isPendingDelete) return;
                              handleOpenAddModal(day.dateStr, shift);
                            }}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-base flex-shrink-0">👤</span>
                                <div className="min-w-0">
                                  <div className={`flex items-center gap-1 flex-wrap ${isPendingDelete ? 'line-through text-gray-500 dark:text-gray-400' : ''}`}>
                                    <span className="font-bold text-gray-900 dark:text-gray-100 truncate">
                                      {shift.user_name || t.common.employee}
                                    </span>
                                    <span className="text-gray-400">
                                      ({shift.role_title || t.teamSchedule.shiftFallback})
                                    </span>
                                  </div>
                                  {draftStatus !== 'clean' && (
                                    <div className="flex items-center gap-2 mt-0.5 text-[11px] font-semibold">
                                      <span
                                        className={
                                          isPendingDelete
                                            ? 'text-rose-600 dark:text-rose-400'
                                            : 'text-indigo-600 dark:text-indigo-400'
                                        }
                                      >
                                        {draftStatus === 'pending_delete'
                                          ? t.teamSchedule.draftDeleteBadge
                                          : draftStatus === 'edited'
                                          ? t.teamSchedule.draftEditedBadge
                                          : t.teamSchedule.draftNewBadge}
                                      </span>
                                      {draftStatus === 'edited' && draftId && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleRevertDraftEdit(draftId);
                                          }}
                                          className="text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 underline cursor-pointer"
                                        >
                                          {t.teamSchedule.undoActionBtn}
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 flex-shrink-0">
                                <div className={`text-right ${isPendingDelete ? 'line-through opacity-70' : ''}`}>
                                  <span className="font-mono text-gray-700 dark:text-gray-300 font-semibold block">
                                    {shift.start_time} – {shift.end_time}
                                  </span>
                                  <span className="text-[10px] text-blue-600 dark:text-blue-400 font-mono">
                                    ~ {getShiftEarned(shift).toLocaleString(locale)}{' '}
                                    {getCurrencySymbol(shift.currency || teamMembers.find((m) => m.id === shift.user_id)?.currency || currentUser?.currency)}
                                  </span>
                                </div>

                                {(() => {
                                  const canDeleteShift = isSuperadmin || isOwn;
                                  if (!canDeleteShift) return null;
                                  return isPendingDelete ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleUndoDeleteWeeklyShift(shift.id);
                                      }}
                                      className="px-2 py-1.5 rounded-lg bg-rose-100 dark:bg-rose-900/50 hover:bg-rose-200 dark:hover:bg-rose-900/80 text-rose-700 dark:text-rose-200 text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                                      title={t.teamSchedule.undoActionBtn}
                                      aria-label={t.teamSchedule.undoActionBtn}
                                    >
                                      <Undo2 className="w-3.5 h-3.5" />
                                      <span>{t.teamSchedule.undoActionBtn}</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleMarkOrRemoveWeeklyShift(shift.id);
                                      }}
                                      className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 active:scale-95 transition cursor-pointer"
                                      title={t.teamSchedule.removeCardTitle}
                                      aria-label={t.teamSchedule.removeCardTitle}
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  );
                                })()}
                              </div>
                            </div>

                            {!isPendingDelete && draftStatus === 'clean' && isSwap && (
                              <div
                                className="mt-2.5 pt-2 border-t border-amber-200 dark:border-amber-800/60"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="flex items-start gap-1.5 text-xs text-amber-800 dark:text-amber-300 mb-2">
                                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
                                  <div>
                                    <span className="font-bold">{t.teamSchedule.onSwapBoardTitle}</span>
                                    {shift.swap_note && (
                                      <div className="text-[11px] text-amber-700 dark:text-amber-400 italic">
                                        «{shift.swap_note}»
                                      </div>
                                    )}
                                  </div>
                                </div>

                                {isOwn ? (
                                  <button
                                    onClick={() => handleCancelSwapWithFeedback(shift.id)}
                                    disabled={isSwapping === shift.id}
                                    className="w-full py-1.5 text-xs font-semibold rounded-lg bg-neutral-200 dark:bg-neutral-700 text-gray-800 dark:text-gray-200 hover:bg-neutral-300 transition"
                                  >
                                    <span>
                                      {isSwapping === shift.id
                                        ? t.teamSchedule.withdrawingSwapBtn
                                        : t.teamSchedule.withdrawSwapBtn}
                                    </span>
                                  </button>
                                ) : isSuperadmin ? (
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleCancelSwapWithFeedback(shift.id)}
                                      disabled={isSwapping === shift.id}
                                      className="flex-1 py-1.5 px-2 text-xs font-semibold rounded-lg bg-neutral-200 dark:bg-neutral-700 text-gray-800 dark:text-gray-200 hover:bg-neutral-300 transition cursor-pointer"
                                    >
                                      <span>
                                        {isSwapping === shift.id
                                          ? t.teamSchedule.withdrawingSwapBtn
                                          : t.teamSchedule.withdrawSwapBtn}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenAddModal(day.dateStr, shift)}
                                      className="flex-1 py-1.5 px-2 text-xs font-bold rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition cursor-pointer"
                                    >
                                      {t.teamSchedule.reassignShiftBtn}
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    onClick={() => handleTakeSwapWithFeedback(shift.id)}
                                    disabled={isSwapping === shift.id}
                                    className="w-full py-2 text-xs font-extrabold rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-98 text-black shadow flex items-center justify-center gap-1.5 transition"
                                  >
                                    <Handshake className="w-4 h-4" />
                                    <span>
                                      {isSwapping === shift.id
                                        ? t.teamSchedule.takingSwapBtn
                                        : t.teamSchedule.takeSwapBtn}
                                    </span>
                                  </button>
                                )}
                              </div>
                            )}

                            {!isPendingDelete && draftStatus === 'clean' && (isOwn || isSuperadmin) && !isSwap && (
                              <div
                                className="mt-2 pt-1 flex justify-end"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  disabled={isSwapping === shift.id}
                                  onClick={() => handleRequestSwapWithFeedback(shift.id, shift.date)}
                                  className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1 cursor-pointer"
                                >
                                  <Repeat className="w-3 h-3" />
                                  <span>
                                    {isSwapping === shift.id
                                      ? t.teamSchedule.sendingSwapBtn
                                      : t.teamSchedule.putOnSwapShortBtn}
                                  </span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="py-2 text-center text-xs text-gray-400">
                      {t.teamSchedule.dayOffPointEmpty}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Draft summary notice + Prominent Approve / Save Weekly Schedule Button */}
          <div className="pt-2 space-y-2">
            {hasWeeklyDraftChanges && (
              <div className="px-3.5 py-2.5 rounded-xl bg-indigo-50/90 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 flex items-center justify-between gap-2 text-xs">
                <div className="text-indigo-900 dark:text-indigo-200 font-semibold leading-snug">
                  <span>{t.teamSchedule.draftBannerPrefix} </span>
                  {draftAdditions.length > 0 && (
                    <span className="font-mono">
                      {t.teamSchedule.draftAddedCountPrefix} {draftAdditions.length}
                    </span>
                  )}
                  {draftAdditions.length > 0 && draftDeletedIds.length > 0 && <span> · </span>}
                  {draftDeletedIds.length > 0 && (
                    <span className="font-mono text-rose-600 dark:text-rose-400">
                      {t.teamSchedule.draftDeletedCountPrefix} {draftDeletedIds.length}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleDiscardAllWeeklyDraft}
                  disabled={isCommittingWeekly}
                  className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 hover:underline flex-shrink-0 cursor-pointer"
                >
                  {t.teamSchedule.discardDraftBtn}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleApproveWeeklySchedule}
              disabled={isCommittingWeekly}
              className="w-full py-3.5 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.99] disabled:opacity-60 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 transition cursor-pointer"
            >
              <Check className="w-5 h-5" />
              <span>{isCommittingWeekly ? t.teamSchedule.savingWeeklyBtn : t.teamSchedule.approveWeeklyBtn}</span>
            </button>
          </div>
        </div>
      ) : (
        /* ========================================================================= */
        /* MODE 2: FIXED MONTH CALENDAR GRID */
        /* ========================================================================= */
        <div key="schedule-fixed-view" className="space-y-4">
          {/* Planned Income Summary Banner (Fixed View) — clickable to export schedule */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setScheduleExportModalOpen(true);
            }}
            title={t.teamSchedule.exportModalTapHint}
            aria-label={t.teamSchedule.exportModalTapHint}
            className="w-full text-left p-3.5 rounded-2xl bg-blue-50/90 dark:bg-blue-950/40 hover:bg-blue-100/80 dark:hover:bg-blue-900/50 active:bg-blue-200/70 dark:active:bg-blue-900/70 active:scale-[0.99] border border-blue-200 dark:border-blue-800/50 hover:border-blue-300 dark:hover:border-blue-600/70 flex items-center justify-between gap-2.5 shadow-xs transition cursor-pointer group"
          >
            <div className="min-w-0">
              <div className="text-xs text-blue-800 dark:text-blue-300 font-bold flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-blue-500 flex-shrink-0" />
                <span className="truncate">
                  {isSuperadmin ? t.teamSchedule.monthPointPlanPrefix : t.teamSchedule.monthPlanSalaryPrefix}{' '}
                  {lang === 'en'
                    ? t.dates.monthsNominative[gridMonth]
                    : t.dates.monthsNominative[gridMonth].toLowerCase()}
                  :
                </span>
              </div>
              <div className="text-xs text-blue-600 dark:text-blue-400 mt-0.5 truncate">
                {userMonthPlannedShiftsCount}{' '}
                {pluralize(lang, userMonthPlannedShiftsCount, {
                  ruOne: t.plurals.shiftOne,
                  ruFew: t.plurals.shiftFew,
                  ruMany: t.plurals.shiftMany,
                  enOne: t.plurals.shiftOne,
                  enMany: t.plurals.shiftMany,
                })}{' '}
                ({userMonthPlannedHours}{t.common.hoursShort} {t.teamSchedule.hoursOnGridSuffix})
              </div>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <div className="text-right">
                <span className="text-base font-extrabold text-blue-700 dark:text-blue-300 font-mono whitespace-nowrap">
                  ~ {userMonthPlannedEarnings.toLocaleString(locale)} {currentCurrencySymbol}
                </span>
                <span className="text-[10px] text-blue-500 block font-medium">
                  {t.teamSchedule.preliminaryCalc}
                </span>
              </div>
              <FileDown className="w-4 h-4 text-blue-500/80 dark:text-blue-400/80 group-hover:text-blue-600 dark:group-hover:text-blue-200 flex-shrink-0 transition" />
            </div>
          </button>

          {/* Pattern Generator Panel (Collapsible, collapsed by default) */}
          <div className="rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 shadow-sm overflow-hidden">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setIsGeneratorExpanded((prev) => !prev);
              }}
              aria-expanded={isGeneratorExpanded}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-gray-50 dark:hover:bg-neutral-800/60 active:bg-gray-100 dark:active:bg-neutral-800 transition cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Wand2 className="w-4 h-4 text-blue-500 flex-shrink-0" />
                <span className="text-xs font-extrabold text-gray-900 dark:text-white truncate">
                  {t.teamSchedule.generatorTitle}
                </span>
              </div>
              <ChevronDown
                className={`w-4 h-4 text-gray-400 dark:text-neutral-400 flex-shrink-0 transition-transform duration-200 ${
                  isGeneratorExpanded ? 'rotate-180 text-blue-500 dark:text-blue-400' : ''
                }`}
              />
            </button>

            <div
              className={`grid transition-all duration-200 ease-out ${
                isGeneratorExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
              }`}
            >
              <div className="overflow-hidden">
                <div className="px-4 pb-4 pt-3 border-t border-gray-100 dark:border-neutral-800 space-y-3">
                  {/* Pattern Template Buttons + Reset Month Grid */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                      <label className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">
                        {t.teamSchedule.genPatternLabel}
                      </label>
                      <button
                        type="button"
                        onClick={handleOpenResetConfirm}
                        disabled={isResetting}
                        className="px-2.5 py-1 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 text-rose-600 dark:text-rose-400 rounded-lg text-[10px] font-extrabold flex items-center gap-1 transition cursor-pointer active:scale-95"
                        title={t.teamSchedule.genResetBtnTitle}
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{isResetting ? t.teamSchedule.genResettingBtn : t.teamSchedule.genResetBtn}</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(['2/2', '3/3', '5/2'] as FixedPattern[]).map((pat) => (
                        <button
                          key={pat}
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            setSelectedPattern(pat);
                            setDayInCycle(1);
                          }}
                          className={`py-2 text-xs font-bold rounded-xl border transition ${
                            selectedPattern === pat
                              ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                              : 'bg-gray-50 dark:bg-neutral-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-neutral-700 hover:bg-gray-100'
                          }`}
                        >
                          {pat}
                        </button>
                      ))}
                    </div>
                  </div>

            {/* Employee Selection */}
            <div>
              <label className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 block mb-1">
                {t.teamSchedule.genEmployeeLabel}
              </label>
              <select
                value={patternUserId}
                onChange={(e) => setPatternUserId(e.target.value)}
                className="w-full bg-gray-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-xl p-2.5 text-xs font-semibold text-gray-800 dark:text-gray-200"
              >
                {teamMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} {m.id === currentUser?.id ? `(${t.common.you})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Date & Cycle phase inputs */}
            <div className="p-3 bg-blue-50/70 dark:bg-blue-950/30 rounded-xl border border-blue-200/80 dark:border-blue-800/40 space-y-2">
              <div className="text-xs font-extrabold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-blue-600" />
                <span>{t.teamSchedule.genPickStartHeader}</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="text-[10px] font-bold text-blue-800 dark:text-blue-300 block mb-1">
                    {t.teamSchedule.genStartDateLabel}
                  </label>
                  <input
                    type="date"
                    value={patternStartDate}
                    onChange={(e) => setPatternStartDate(e.target.value)}
                    className="w-full bg-white dark:bg-neutral-800 border border-blue-300 dark:border-neutral-700 rounded-xl p-2 font-mono font-bold text-gray-900 dark:text-gray-100 text-xs"
                  />
                </div>

                {selectedPattern !== '5/2' && (
                  <div>
                    <label className="text-[10px] font-bold text-blue-800 dark:text-blue-300 block mb-1">
                      {t.teamSchedule.genCycleDayQuestion}
                    </label>
                    <select
                      value={dayInCycle}
                      onChange={(e) => setDayInCycle(Number(e.target.value))}
                      className="w-full bg-white dark:bg-neutral-800 border border-blue-300 dark:border-neutral-700 rounded-xl p-2 font-semibold text-gray-900 dark:text-gray-100 text-xs"
                    >
                      {getCycleOptions().map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>

                  {/* Submit Generator Button */}
                  <button
                    type="button"
                    onClick={handleGeneratePatternSubmit}
                    disabled={isGenerating}
                    className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow transition cursor-pointer"
                  >
                    <RefreshCw className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`} />
                    <span>
                      {isGenerating
                        ? t.teamSchedule.genFillingBtn
                        : `${t.teamSchedule.genFillGridPrefix} ${selectedPattern} ${t.teamSchedule.genFillGridSuffix}`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Month Calendar Grid Title & Month Pager */}
          <div className="flex items-center justify-between bg-white dark:bg-neutral-900 p-3 rounded-2xl border border-gray-100 dark:border-neutral-800 shadow-sm">
            <span className="text-xs font-bold text-gray-900 dark:text-white">
              {t.teamSchedule.gridMonthHeadingPrefix} {t.dates.monthsNominative[gridMonth]} {gridYear}
            </span>

            <div className="flex items-center gap-1 bg-gray-100 dark:bg-neutral-800 rounded-lg p-0.5">
              <button
                onClick={() => {
                  triggerHaptic('light');
                  setMonthDate(new Date(gridYear, gridMonth - 1, 1));
                }}
                className="p-1 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white rounded"
                title={t.teamSchedule.prevMonthTitle}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-semibold px-2 text-gray-800 dark:text-gray-200">
                {t.dates.monthsNominative[gridMonth]}
              </span>
              <button
                onClick={() => {
                  triggerHaptic('light');
                  setMonthDate(new Date(gridYear, gridMonth + 1, 1));
                }}
                className="p-1 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white rounded"
                title={t.teamSchedule.nextMonthTitle}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Full Month Calendar Matrix */}
          <div className="bg-white dark:bg-neutral-900 rounded-2xl p-3 border border-gray-100 dark:border-neutral-800 shadow-sm">
            <div className="grid grid-cols-7 gap-1 text-center mb-2">
              {t.dates.weekdaysMonFirst.map((w, idx) => (
                <div
                  key={w}
                  className={`text-xs font-semibold ${
                    idx >= 5 ? 'text-rose-500/80 dark:text-rose-400/80' : 'text-gray-400 dark:text-gray-500'
                  }`}
                >
                  {w}
                </div>
              ))}
            </div>

            {/* Days Grid */}
            <div className="grid grid-cols-7 gap-1">
              {monthCells.map((cell, idx) => {
                const isWorkingUser = cell.dayShifts.some((s) => isUserOwnShift(s, currentUser) && !s.is_day_off);
                const hasSwapSeeking = cell.dayShifts.some((s) => s.swap_status === 'seeking_swap');
                const activeShifts = cell.dayShifts.filter((s) => !s.is_day_off);
                const cellNotes = notesByDate.get(cell.dateStr) || [];
                const hasCellNotes = cellNotes.length > 0;

                return (
                  <button
                    key={`month-grid-${cell.dateStr}-${idx}`}
                    onClick={() => openDayDrawer(cell.dateStr)}
                    className={`min-h-[54px] p-1 rounded-xl border flex flex-col justify-between text-left transition-all relative ${
                      hasSwapSeeking
                        ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-500/80 text-amber-900 dark:text-amber-100'
                        : isWorkingUser
                        ? 'bg-blue-500 text-white border-blue-600 shadow-sm scale-[1.02]'
                        : cell.isCurrentMonth
                        ? hasCellNotes
                          ? 'bg-teal-50/60 dark:bg-teal-950/25 border-teal-400/70 dark:border-teal-600/60 hover:bg-teal-100/60 dark:hover:bg-teal-950/40 text-gray-900 dark:text-gray-100'
                          : 'bg-gray-50 dark:bg-neutral-800/60 border-gray-200 dark:border-neutral-700 hover:bg-gray-100 dark:hover:bg-neutral-700/80 text-gray-900 dark:text-gray-100'
                        : 'bg-transparent border-transparent text-gray-300 dark:text-neutral-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-0.5 text-[11px] font-bold">
                      <span>{cell.dayNum}</span>
                      <div className="flex items-center gap-0.5">
                        {hasCellNotes && (
                          <StickyNote
                            className={`w-2.5 h-2.5 flex-shrink-0 ${
                              isWorkingUser ? 'text-teal-100' : 'text-teal-600 dark:text-teal-400'
                            }`}
                          />
                        )}
                        {hasSwapSeeking ? (
                          <span className="text-[10px] text-amber-600 dark:text-amber-400 animate-pulse">🔄</span>
                        ) : activeShifts.length > 0 ? (
                          <span
                            className={`text-[9px] px-1 rounded font-mono ${
                              isWorkingUser ? 'bg-white/30 text-white' : 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300'
                            }`}
                          >
                            {activeShifts.length}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="mt-1 space-y-0.5 overflow-hidden">
                      {activeShifts.slice(0, 2).map((s) => (
                        <div
                          key={s.id}
                          className={`text-[9px] truncate px-1 py-0.5 rounded font-medium leading-none ${
                            s.swap_status === 'seeking_swap'
                              ? 'bg-amber-500 text-black font-extrabold'
                              : isUserOwnShift(s, currentUser)
                              ? isWorkingUser ? 'bg-white/25 text-white font-bold' : 'bg-blue-200 text-blue-900'
                              : 'bg-gray-200 dark:bg-neutral-700 text-gray-700 dark:text-gray-300'
                          }`}
                        >
                          {s.user_name?.split(' ')[0] || t.teamSchedule.shiftFallback}
                        </div>
                      ))}
                      {activeShifts.length > 2 && (
                        <div className="text-[8px] text-gray-400 text-center leading-none">
                          {t.teamSchedule.morePrefix}{activeShifts.length - 2} {t.teamSchedule.moreSuffix}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Selected Day Drawer Modal (Shifts + Point Notes) */}
      {selectedMonthDate && (() => {
        const [dYear, dMonth, dDay] = selectedMonthDate.split('-').map(Number);
        const drawerTitleDate = `${dDay || 1} ${t.dates.monthsGenitive[(dMonth || 1) - 1] || ''}`;
        const authorOptions = teamMembers.length > 0
          ? teamMembers
          : currentUser && !currentUser.is_superadmin
          ? [currentUser]
          : [];

        return (
          <div key="selected-month-date-drawer" className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs">
            <div className="fixed inset-0" onClick={() => setSelectedMonthDate(null)} />

            <div className="relative w-full max-w-md max-h-[88dvh] bg-neutral-900 text-white rounded-t-3xl p-5 shadow-2xl border-t border-neutral-800 z-10 flex flex-col overflow-hidden">
              <div className="w-12 h-1.5 bg-neutral-700 rounded-full mx-auto mb-3 flex-shrink-0" />

              <div className="flex items-center justify-between pb-2.5 border-b border-neutral-800 flex-shrink-0">
                <div>
                  <h3 className="text-base font-extrabold font-sans">
                    {t.teamSchedule.dayModalTitle} {drawerTitleDate}
                    {dYear ? '' : ''}
                  </h3>
                  <span className="text-[11px] text-neutral-400 font-mono">
                    {selectedMonthDate}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedMonthDate(null)}
                  className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain py-3 space-y-3">
                {/* Shifts for this day */}
                {selectedMonthDayShifts.length > 0 ? (
                  <div className="space-y-2">
                    {selectedMonthDayShifts.map((shift) => {
                      const isOwn = isUserOwnShift(shift, currentUser);
                      const isSwap = shift.swap_status === 'seeking_swap';
                      const canDeleteShift = isSuperadmin || isOwn;

                      return (
                        <div
                          key={shift.id}
                          className={`p-3 rounded-xl border transition ${
                            isSwap
                              ? 'bg-amber-950/40 border-amber-500/60'
                              : isOwn
                              ? 'bg-blue-950/40 border-blue-600/50'
                              : 'bg-neutral-800/60 border-neutral-700/60'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs mb-1 gap-2">
                            <div className="font-bold flex items-center gap-1.5 min-w-0">
                              <span>👤</span>
                              <span className="truncate">{shift.user_name || t.common.employee}</span>
                              <span className="text-neutral-400 font-normal truncate">
                                ({shift.role_title || t.teamSchedule.shiftFallback})
                              </span>
                            </div>
                            <span className="font-mono font-semibold text-blue-400 flex-shrink-0">
                              {shift.start_time} – {shift.end_time}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-neutral-300">
                            <span>{t.teamSchedule.plannedIncomeDrawerLabel}</span>
                            <b className="font-mono text-blue-300">
                              ~ {getShiftEarned(shift).toLocaleString(locale)}{' '}
                              {getCurrencySymbol(shift.currency || teamMembers.find((m) => m.id === shift.user_id)?.currency || currentUser?.currency)}
                            </b>
                          </div>

                          {isSwap ? (
                            <div className="mt-2.5 pt-2 border-t border-amber-800/60">
                              <div className="text-xs text-amber-300 font-bold flex items-center gap-1 mb-1.5">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>{t.teamSchedule.onSwapBoardTitle}</span>
                              </div>
                              {isOwn ? (
                                <button
                                  type="button"
                                  disabled={isSwapping === shift.id}
                                  onClick={() => handleCancelSwapWithFeedback(shift.id)}
                                  className="w-full py-2 bg-neutral-800 text-amber-300 font-bold text-xs rounded-xl hover:bg-neutral-700 flex items-center justify-center gap-1.5 transition"
                                >
                                  <span>
                                    {isSwapping === shift.id
                                      ? t.teamSchedule.withdrawingSwapBtn
                                      : t.teamSchedule.withdrawSwapBtn}
                                  </span>
                                </button>
                              ) : isSuperadmin ? (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={isSwapping === shift.id}
                                    onClick={() => handleCancelSwapWithFeedback(shift.id)}
                                    className="flex-1 py-2 px-2 bg-neutral-800 text-amber-300 font-bold text-xs rounded-xl hover:bg-neutral-700 flex items-center justify-center gap-1 transition cursor-pointer"
                                  >
                                    <span>
                                      {isSwapping === shift.id
                                        ? t.teamSchedule.withdrawingSwapBtn
                                        : t.teamSchedule.withdrawSwapBtn}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const dateForEdit = selectedMonthDate;
                                      setSelectedMonthDate(null);
                                      handleOpenAddModal(dateForEdit, shift);
                                    }}
                                    className="flex-1 py-2 px-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1 transition cursor-pointer"
                                  >
                                    {t.teamSchedule.reassignShiftBtn}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isSwapping === shift.id}
                                  onClick={() => handleTakeSwapWithFeedback(shift.id)}
                                  className="w-full py-2 bg-amber-500 text-black font-extrabold text-xs rounded-xl hover:bg-amber-400 flex items-center justify-center gap-1.5 transition shadow"
                                >
                                  <Handshake className="w-4 h-4" />
                                  <span>
                                    {isSwapping === shift.id
                                      ? t.teamSchedule.takingSwapBtn
                                      : t.teamSchedule.takeSwapBtn}
                                  </span>
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="mt-2 pt-2 border-t border-neutral-800 flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  const dateForEdit = selectedMonthDate;
                                  setSelectedMonthDate(null);
                                  handleOpenAddModal(dateForEdit, shift);
                                }}
                                className="text-[11px] font-semibold text-blue-400 hover:underline cursor-pointer"
                              >
                                {t.teamSchedule.editTimeLink}
                              </button>

                              <div className="flex items-center gap-3">
                                {(isOwn || isSuperadmin) && (
                                  <button
                                    type="button"
                                    disabled={isSwapping === shift.id}
                                    onClick={() => handleRequestSwapWithFeedback(shift.id, shift.date)}
                                    className="text-[11px] font-bold text-amber-400 hover:underline flex items-center gap-1 cursor-pointer"
                                  >
                                    <Repeat className="w-3.5 h-3.5" />
                                    <span>
                                      {isSwapping === shift.id
                                        ? t.teamSchedule.sendingSwapBtn
                                        : t.teamSchedule.putOnSwapShortBtn}
                                    </span>
                                  </button>
                                )}

                                {canDeleteShift && scheduleMode === 'weekly' && (
                                  <button
                                    type="button"
                                    onClick={() => handleMarkOrRemoveWeeklyShift(shift.id)}
                                    className="p-1 rounded-lg text-neutral-400 hover:text-rose-400 hover:bg-rose-950/50 transition cursor-pointer"
                                    title={t.teamSchedule.removeCardTitle}
                                    aria-label={t.teamSchedule.removeCardTitle}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="py-3 text-center text-xs text-neutral-400">
                    {t.teamSchedule.dayModalEmpty}
                  </div>
                )}

                {/* Team Notes Section inside Day Drawer */}
                {(selectedDayNotes.length > 0 || isAddingNoteInDrawer) && (
                  <div className="pt-2 border-t border-neutral-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-teal-400 flex items-center gap-1.5">
                        <StickyNote className="w-3.5 h-3.5" />
                        <span>{t.teamSchedule.notesSectionTitle}</span>
                      </span>
                      {selectedDayNotes.length > 0 && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-teal-950/70 text-teal-300 border border-teal-800/60">
                          {selectedDayNotes.length}
                        </span>
                      )}
                    </div>

                    {selectedDayNotes.length > 0 && (
                      <div className="space-y-1.5">
                        {selectedDayNotes.map((note) => {
                          const isDeleting = deletingNoteId === note.id;
                          return (
                            <div
                              key={note.id}
                              className="p-2.5 rounded-xl bg-teal-950/30 border border-teal-800/50 flex items-start justify-between gap-2"
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="text-xs text-neutral-100 leading-snug break-words">
                                  {note.time && (
                                    <span className="font-mono font-bold text-teal-300 mr-1.5">
                                      {note.time} —
                                    </span>
                                  )}
                                  <span className="font-medium">{note.text}</span>
                                </div>
                                <div className="text-[10px] font-semibold text-neutral-400">
                                  👤 {note.author_name}
                                </div>
                              </div>

                              {onDeleteTeamNote && (
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => handleDeleteDrawerNote(note.id)}
                                  className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-400 hover:bg-rose-950/50 transition cursor-pointer flex-shrink-0 disabled:opacity-50"
                                  title={t.teamSchedule.deleteNoteTitle}
                                  aria-label={t.teamSchedule.deleteNoteTitle}
                                >
                                  {isDeleting ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Inline Add Note Form */}
                    {isAddingNoteInDrawer && (
                      <form
                        onSubmit={handleSaveDrawerNote}
                        className="p-3 rounded-2xl bg-neutral-800/80 border border-teal-700/50 space-y-2.5"
                      >
                        {noteError && (
                          <div className="p-2 rounded-lg bg-rose-950/60 border border-rose-500/40 text-rose-200 text-[11px] font-semibold">
                            {noteError}
                          </div>
                        )}

                        {authorOptions.length > 0 && (
                          <div>
                            <label className="block text-[10px] font-bold text-neutral-400 mb-1">
                              {t.teamSchedule.noteAuthorLabel}
                            </label>
                            <select
                              value={noteAuthorId}
                              onChange={(e) => setNoteAuthorId(e.target.value)}
                              className="w-full bg-neutral-900 border border-neutral-700 rounded-xl px-2.5 py-2 text-xs font-semibold text-white focus:outline-none focus:border-teal-500"
                            >
                              {authorOptions.map((emp) => (
                                <option key={emp.id} value={emp.id}>
                                  {emp.name || emp.username}
                                  {!isSuperadmin && emp.id === currentUser?.id ? ` (${t.common.you})` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div className="grid grid-cols-[108px_1fr] gap-2">
                          <div>
                            <label className="block text-[10px] font-bold text-neutral-400 mb-1 truncate">
                              {t.teamSchedule.noteTimeLabel}
                            </label>
                            <input
                              type="time"
                              value={noteTimeInput}
                              onChange={(e) => setNoteTimeInput(e.target.value)}
                              className="w-full bg-neutral-900 border border-neutral-700 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-white focus:outline-none focus:border-teal-500"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-neutral-400 mb-1">
                              {t.teamSchedule.noteTextLabel}
                            </label>
                            <input
                              type="text"
                              maxLength={140}
                              autoFocus
                              value={noteTextInput}
                              onChange={(e) => setNoteTextInput(e.target.value)}
                              placeholder={t.teamSchedule.noteTextPlaceholder}
                              className="w-full bg-neutral-900 border border-neutral-700 rounded-xl px-3 py-2 text-xs font-medium text-white placeholder:text-neutral-500 focus:outline-none focus:border-teal-500"
                            />
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            disabled={isSavingNote}
                            onClick={() => {
                              setIsAddingNoteInDrawer(false);
                              setNoteError('');
                            }}
                            className="flex-1 py-2.5 rounded-xl bg-neutral-700 hover:bg-neutral-600 text-xs font-bold text-neutral-200 transition cursor-pointer"
                          >
                            {t.common.cancel}
                          </button>
                          <button
                            type="submit"
                            disabled={isSavingNote}
                            className="flex-[1.6] py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-xs font-extrabold text-white flex items-center justify-center gap-1.5 transition cursor-pointer"
                          >
                            {isSavingNote ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>{t.teamSchedule.savingNoteBtn}</span>
                              </>
                            ) : (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>{t.teamSchedule.saveNoteBtn}</span>
                              </>
                            )}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>

              {/* Action Buttons: Choose between Assign Shift or Add Note */}
              {!isAddingNoteInDrawer && (
                <div className="pt-2.5 border-t border-neutral-800 grid grid-cols-2 gap-2 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const dateStr = selectedMonthDate;
                      setSelectedMonthDate(null);
                      handleOpenAddModal(dateStr);
                    }}
                    className="py-3 px-2 bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow cursor-pointer transition"
                  >
                    <Plus className="w-4 h-4 flex-shrink-0" />
                    <span className="truncate">{t.teamSchedule.assignShiftShortBtn}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setNoteError('');
                      setNoteAuthorId((prev) => prev || resolveDefaultNoteAuthorId());
                      setIsAddingNoteInDrawer(true);
                    }}
                    className="py-3 px-2 bg-teal-600 hover:bg-teal-500 text-white font-extrabold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow cursor-pointer transition"
                  >
                    <StickyNote className="w-4 h-4 flex-shrink-0" />
                    <span className="truncate">{t.teamSchedule.addNoteBtn}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Confirmation Modal for Resetting Month Grid */}
      {showResetConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
          <div className="w-full max-w-sm bg-neutral-900 border border-neutral-800 rounded-2xl p-5 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center flex-shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">{t.teamSchedule.resetConfirmTitle}</h3>
                <p className="text-xs text-neutral-400 mt-0.5">
                  {t.dates.monthsNominative[monthDate.getMonth()]} {monthDate.getFullYear()}
                </p>
              </div>
            </div>

            <p className="text-xs text-neutral-300 leading-relaxed">
              {t.teamSchedule.resetConfirmQuestionStart}{' '}
              <strong className="text-white">
                {t.dates.monthsNominative[monthDate.getMonth()]} {monthDate.getFullYear()}
              </strong>{' '}
              {t.teamSchedule.resetConfirmQuestionMid}{' '}
              <strong className="text-white">
                {(teamMembers.find((m) => m.id === patternUserId) || currentUser)?.name || t.common.employee}
              </strong>
              ?
            </p>
            <p className="text-[11px] text-rose-400 bg-rose-950/30 border border-rose-800/40 rounded-lg p-2">
              {t.teamSchedule.resetConfirmWarning}
            </p>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowResetConfirmModal(false)}
                className="flex-1 py-2.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                onClick={handleConfirmResetMonthGrid}
                disabled={isResetting}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-500 active:scale-98 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isResetting ? t.teamSchedule.resetCleaningBtn : t.teamSchedule.resetConfirmYesBtn}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification: Shift Swap */}
      {swapToastMessage && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-md w-[92%] bg-amber-500 text-black px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-2.5 text-xs font-extrabold animate-in fade-in slide-in-from-top-3 duration-200">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span className="flex-1 leading-snug">{swapToastMessage}</span>
          <button
            type="button"
            onClick={() => setSwapToastMessage(null)}
            className="p-1 hover:bg-black/15 rounded-lg text-black text-sm"
          >
            ✕
          </button>
        </div>
      )}

      {/* Toast Notification: Grid Reset */}
      {resetToastMessage && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-md w-[92%] bg-emerald-600 text-white px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-2.5 text-xs font-extrabold animate-in fade-in slide-in-from-top-3 duration-200">
          <Check className="w-4 h-4 flex-shrink-0" />
          <span className="flex-1 leading-snug">{resetToastMessage}</span>
          <button
            type="button"
            onClick={() => setResetToastMessage(null)}
            className="p-1 hover:bg-white/15 rounded-lg text-white text-sm"
          >
            ✕
          </button>
        </div>
      )}


      {/* Planned Shift Modal */}
      {modalOpen && (
        <PlannedShiftModal
          isOpen={modalOpen}
          dateStr={selectedDateForModal}
          existingPlannedShift={selectedShiftForModal}
          initialUserId={selectedUserIdForModal}
          currentUser={currentUser}
          teamMembers={teamMembers}
          onClose={() => {
            setModalOpen(false);
            setSelectedUserIdForModal(undefined);
          }}
          onSave={handleSaveModalShift}
          onDelete={handleModalDeleteShift}
        />
      )}

      {/* Team Schedule Export Modal (Excel / CSV) */}
      <TeamScheduleExportModal
        isOpen={scheduleExportModalOpen}
        onClose={() => setScheduleExportModalOpen(false)}
        pointName={currentUser?.workplace_name || currentUser?.workplace_code || t.common.point}
        pointCode={currentUser?.workplace_code}
        periodLabel={
          scheduleMode === 'weekly'
            ? `${rangeStart} – ${rangeEnd}`
            : `${t.dates.monthsNominative[gridMonth]} ${gridYear}`
        }
        shiftsCount={
          scheduleMode === 'weekly'
            ? activeWeeklyShifts.filter((s) => viewingWeekDates.has(s.date) && !s.is_day_off).length
            : activeFixedShifts.filter((s) => s.date.startsWith(currentMonthStr) && !s.is_day_off).length
        }
        plannedHours={scheduleMode === 'weekly' ? userWeekPlannedHours : userMonthPlannedHours}
        plannedEarnings={scheduleMode === 'weekly' ? userWeekPlannedEarnings : userMonthPlannedEarnings}
        currencySymbol={currentCurrencySymbol}
        isSuperadmin={isSuperadmin}
        onExport={handleExportTeamSchedule}
      />
    </div>
  );
};
