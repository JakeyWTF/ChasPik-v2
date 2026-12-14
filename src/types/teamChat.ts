export type TeamChatTag = 'обычное' | 'важно' | 'стоп' | 'поломка';

export type TeamChatAttachmentType = 'ttk' | 'revision' | 'handover' | 'booking';

export type TeamChatFilter = 'all' | 'important_stop' | 'attachments';

export type TeamChatStorageMode = 'supabase' | 'local_fallback';

export interface TtkAttachmentData {
  kind: 'ttk';
  ttkId: string;
  title: string;
  category?: string;
  yieldLabel?: string;
  ingredientsCount?: number;
  subtitle?: string;
}

export interface RevisionAttachmentData {
  kind: 'revision';
  revisionId: string;
  title: string;
  revisionDate?: string;
  venueName?: string;
  enteredCount: number;
  totalCount: number;
  status?: string;
}

export interface HandoverAttachmentData {
  kind: 'handover';
  handoverId: string;
  shiftDate: string;
  fromEmployee?: string;
  toEmployee?: string;
  cashStatus?: string;
  keysStatus?: string;
  openTasksCount: number;
  totalTasksCount: number;
  checklistDoneCount: number;
  checklistTotalCount: number;
  isAcknowledged?: boolean;
}

export interface BookingAttachmentData {
  kind: 'booking';
  bookingId?: string;
  guestName: string;
  guestPhone?: string;
  bookingDate: string;
  startTime: string;
  guestsCount: number;
  tableLabel?: string;
  zoneLabel?: string;
  notes?: string;
  status?: string;
}

export type TeamChatAttachmentData =
  | TtkAttachmentData
  | RevisionAttachmentData
  | HandoverAttachmentData
  | BookingAttachmentData;

export interface TeamChatReactions {
  ack?: string[];
  [key: string]: string[] | undefined;
}

export interface TeamChatMessage {
  id: string;
  point_code: string;
  sender_name: string;
  sender_role: string | null;
  tag: TeamChatTag;
  text: string;
  attachment_type: TeamChatAttachmentType | null;
  attachment_data: TeamChatAttachmentData | null;
  is_pinned: boolean;
  reactions: TeamChatReactions;
  created_at: string;
}

export interface SendTeamChatMessagePayload {
  senderName: string;
  senderRole?: string | null;
  tag: TeamChatTag;
  text: string;
  attachmentType?: TeamChatAttachmentType | null;
  attachmentData?: TeamChatAttachmentData | null;
  isPinned?: boolean;
}
