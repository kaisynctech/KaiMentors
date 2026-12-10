export type ConversationType = "direct" | "group" | "announcement";
export type ConversationPostPolicy = "mentors_only" | "everyone";
export type ContentAccessScope = "all_verified" | "restricted";

export interface StudentGroupSummary {
  id: string;
  name: string;
  description: string | null;
  color: string;
  isActive: boolean;
  isSystem: boolean;
  memberIds: string[];
  conversationId: string | null;
}

export interface CommunityStudent {
  applicationId: string;
  userId: string;
  fullName: string;
  email: string | null;
}

export interface WorkspaceMentor {
  userId: string;
  fullName: string;
  role: "owner" | "mentor";
}

export interface ConversationSummary {
  id: string;
  type: ConversationType;
  title: string;
  lastMessageAt: string | null;
  lastMessage: string | null;
  unread: boolean;
  postPolicy: ConversationPostPolicy;
  createdBy: string;
  isAllStudents: boolean;
  isMuted?: boolean;
}

export interface DailySignalSummary {
  id: string;
  title: string;
  body: string;
  signalDate: string;
  conversationId: string;
  messageId: string;
  createdAt: string;
}

export interface ConversationSettings {
  postPolicy: ConversationPostPolicy;
  allowPhotosVideos: boolean;
  allowDocuments: boolean;
  allowVoiceNotes: boolean;
  slowModeSeconds: number;
  autoJoinNewStudents?: boolean;
}

export interface ConversationMessage {
  id: string;
  body: string;
  deleted?: boolean;
  senderUserId: string;
  senderName: string;
  createdAt: string;
  attachments: Array<{
    id: string;
    fileName: string;
    mimeType: string;
    fileSize?: number;
    url?: string | null;
  }>;
  reactions?: Array<{ emoji: string; count: number; mine: boolean }>;
  seenCount?: number;
  replyTo?: {
    id: string;
    senderName: string;
    body: string;
    deleted: boolean;
  } | null;
  mentionedUserIds?: string[];
  pinned?: boolean;
  requiresAck?: boolean;
  ackedByMe?: boolean;
  ackCount?: number;
  ackTotal?: number;
  editedAt?: string | null;
  starred?: boolean;
  poll?: {
    question: string;
    allowMultiple: boolean;
    options: Array<{ text: string; count: number; mine: boolean }>;
    voterCount: number;
  } | null;
}
