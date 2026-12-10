"use client";

import {
  BarChart3,
  Bell,
  BellOff,
  ChevronLeft,
  ChevronRight,
  CheckCheck,
  CornerUpLeft,
  Eye,
  FileText,
  FileUp,
  Image as ImageIcon,
  Info,
  Link2,
  Loader2,
  MessageCircle,
  Mic,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Send,
  Settings,
  ShieldCheck,
  SmilePlus,
  Star,
  Square,
  Trash2,
  TrendingUp,
  UsersRound,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  type CSSProperties,
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  CommunityStudent,
  ConversationMessage,
  ConversationSettings,
  ConversationSummary,
  DailySignalSummary,
  WorkspaceMentor,
} from "@/lib/community";
import {
  acceptList,
  attachmentKind,
  formatFileSize,
  isKindAllowed,
  MAX_MESSAGE_FILE_BYTES,
  MESSAGE_REACTIONS,
  normalizeMimeType,
  PLACEHOLDER_BODIES,
  safeStorageFileName,
} from "@/lib/message-attachments";
import { createClient } from "@/lib/supabase/browser";
import { splitByLinks } from "@/lib/message-links";
import { personColour } from "@/lib/person-colour";
import styles from "./messages-workspace.module.css";

const DEFAULT_SETTINGS: ConversationSettings = {
  postPolicy: "mentors_only",
  allowPhotosVideos: true,
  allowDocuments: true,
  allowVoiceNotes: true,
  slowModeSeconds: 0,
};

const MAX_VOICE_NOTE_SECONDS = 300;

interface GroupMember {
  userId: string;
  fullName: string;
  isMentor: boolean;
  isYou: boolean;
  isAdmin?: boolean;
}

interface SharedFile {
  id: string;
  messageId: string;
  kind: "image" | "video" | "audio" | "document";
  name: string;
  mimeType: string;
  size: number | null;
  url: string | null;
  sender: string;
  createdAt: string;
}

interface SharedLink {
  id: string;
  messageId: string;
  url: string;
  host: string;
  sender: string;
  createdAt: string;
}

interface SharedStar {
  id: string;
  messageId: string;
  body: string;
  sender: string;
  createdAt: string;
}

interface SharedContent {
  media: SharedFile[];
  docs: SharedFile[];
  links: SharedLink[];
  starred: SharedStar[];
}

const EDIT_WINDOW_MS = 15 * 60 * 1000;

function formatSharedDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

export function MessagesWorkspace({
  conversations,
  students,
  userId,
  traderId,
  mode,
  initialConversationId,
  studentApplicationId,
  workspaceMentors = [],
  initialTodaySignal = null,
  allStudentsConversationId,
  initialDraft,
}: {
  conversations: ConversationSummary[];
  students: CommunityStudent[];
  userId: string;
  traderId: string;
  mode: "mentor" | "student";
  initialConversationId?: string;
  studentApplicationId?: string;
  workspaceMentors?: WorkspaceMentor[];
  initialTodaySignal?: DailySignalSummary | null;
  allStudentsConversationId?: string;
  initialDraft?: string;
}) {
  const router = useRouter();
  const [conversationRows, setConversationRows] = useState(conversations);
  const [activeId, setActiveId] = useState(
    conversations.some((row) => row.id === initialConversationId)
      ? initialConversationId ?? ""
      : conversations[0]?.id ?? "",
  );
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [loading, setLoading] = useState(Boolean(activeId));
  const [sending, setSending] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createMode, setCreateMode] = useState<"direct" | "group" | null>(null);
  const [signalModalOpen, setSignalModalOpen] = useState(false);
  const [postingSignal, setPostingSignal] = useState(false);
  const [todaySignal, setTodaySignal] = useState(initialTodaySignal);
  const [canPostServer, setCanPostServer] = useState(true);
  const [mentorPickerOpen, setMentorPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [threadSearch, setThreadSearch] = useState("");
  const [error, setError] = useState("");
  const [settings, setSettings] = useState<ConversationSettings>(DEFAULT_SETTINGS);
  const [isMentorServer, setIsMentorServer] = useState(mode === "mentor");
  const [conversationTraderId, setConversationTraderId] = useState(traderId);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [sendStatus, setSendStatus] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [members, setMembers] = useState<GroupMember[] | null>(null);
  const [infoTab, setInfoTab] = useState<
    "members" | "media" | "docs" | "links" | "starred"
  >("members");
  const [isAdminServer, setIsAdminServer] = useState(false);
  const [editing, setEditing] = useState<ConversationMessage | null>(null);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollOptions, setPollOptions] = useState<string[]>(["", ""]);
  const [creatingPoll, setCreatingPoll] = useState(false);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [typingNames, setTypingNames] = useState<Record<string, { name: string; at: number }>>({});
  const typingChannelRef = useRef<ReturnType<
    ReturnType<typeof createClient>["channel"]
  > | null>(null);
  const lastTypingSentRef = useRef(0);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [shared, setShared] = useState<SharedContent | null>(null);
  const [sharedLoading, setSharedLoading] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<ConversationMessage | null>(null);
  const [draft, setDraft] = useState("");
  const [mentionIds, setMentionIds] = useState<string[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [requiresAck, setRequiresAck] = useState(false);
  const [pinned, setPinned] = useState<
    Array<{ id: string; body: string; senderName: string }>
  >([]);
  const [isMuted, setIsMuted] = useState(false);
  const [ackFor, setAckFor] = useState<{
    messageId: string;
    people: Array<{ userId: string; fullName: string; at: string | null }> | null;
  } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastMessageIdRef = useRef<string | null>(null);
  const [seenFor, setSeenFor] = useState<{
    messageId: string;
    people: Array<{ userId: string; fullName: string; seenAt: string }> | null;
  } | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const discardRecordingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const conversationRowsRef = useRef(conversationRows);
  useEffect(() => {
    conversationRowsRef.current = conversationRows;
  }, [conversationRows]);

  const activeConversation =
    conversationRows.find((conversation) => conversation.id === activeId) ??
    null;
  const visibleConversations = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return conversationRows;
    return conversationRows.filter((conversation) =>
      `${conversation.title} ${conversation.lastMessage ?? ""}`
        .toLowerCase()
        .includes(query),
    );
  }, [conversationRows, search]);

  const visibleMessages = useMemo(() => {
    const query = threadSearch.trim().toLowerCase();
    if (!query) return messages;
    return messages.filter((message) =>
      message.body.toLowerCase().includes(query),
    );
  }, [messages, threadSearch]);

  // silent: background refresh (every 30 s, realtime, after an action).
  // It never shows the spinner and only scrolls when a new message arrived
  // and the reader was already near the bottom, so nothing jumps.
  const loadMessages = useCallback(async (conversationId: string, silent = false) => {
    if (!silent) {
      setLoading(true);
      setError("");
    }
    const response = await fetch(
      `/api/messages?conversationId=${encodeURIComponent(conversationId)}`,
      { cache: "no-store" },
    );
    const payload = await response.json();
    setLoading(false);
    if (!response.ok) {
      setError(payload.error ?? "Messages could not be loaded.");
      return;
    }
    const list = listRef.current;
    const nearBottom = list
      ? list.scrollHeight - list.scrollTop - list.clientHeight < 120
      : true;
    const incoming = payload.messages as ConversationMessage[];
    const newLastId = incoming.at(-1)?.id ?? null;
    const hasNew = newLastId !== lastMessageIdRef.current;
    lastMessageIdRef.current = newLastId;
    setMessages(incoming);
    setPinned(payload.pinned ?? []);
    setIsMuted(Boolean(payload.isMuted));
    setCanPostServer(Boolean(payload.canPost));
    setIsMentorServer(Boolean(payload.isMentor));
    setIsAdminServer(Boolean(payload.isAdmin));
    if (payload.traderId) setConversationTraderId(String(payload.traderId));
    setSettings({ ...DEFAULT_SETTINGS, ...(payload.settings ?? {}) });
    const latest = (payload.messages as ConversationMessage[]).at(-1);
    setConversationRows((current) =>
      current.map((conversation) =>
        conversation.id === conversationId
          ? {
              ...conversation,
              ...(latest
                ? {
                    lastMessage: latest.deleted
                      ? "This message was deleted"
                      : latest.body,
                    lastMessageAt: latest.createdAt,
                  }
                : {}),
              unread: false,
              postPolicy: payload.postPolicy ?? conversation.postPolicy,
            }
          : conversation,
      ),
    );
    if (!silent || (hasNew && nearBottom)) {
      requestAnimationFrame(() => {
        const element = listRef.current;
        if (element) element.scrollTop = element.scrollHeight;
      });
    }
    void fetch("/api/messages/unread", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId }),
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    setThreadSearch("");
    setPendingFiles([]);
    setConfirmDeleteId(null);
    setMembers(null);
    setShared(null);
    setInfoTab("members");
    setEditing(null);
    setPollOpen(false);
    setLightbox(null);
    setTypingNames({});
    setSettingsOpen(false);
    setInfoOpen(false);
    setPickerFor(null);
    setSeenFor(null);
    setAckFor(null);
    setReplyTo(null);
    setMentionIds([]);
    setMentionQuery(null);
    setRequiresAck(false);
    setPinned([]);
    lastMessageIdRef.current = null;
    setDraft(activeId && activeId === initialConversationId ? initialDraft ?? "" : "");
    if (activeId) void loadMessages(activeId);
    else setMessages([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, loadMessages]);

  // People in this chat, for @mentions and Group info.
  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    void fetch(
      `/api/messages/members?conversationId=${encodeURIComponent(activeId)}`,
      { cache: "no-store" },
    )
      .then((response) => (response.ok ? response.json() : { members: [] }))
      .then((payload: { members?: GroupMember[] }) => {
        if (!cancelled) setMembers(payload.members ?? []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeId, loadMessages]);

  useEffect(() => {
    if (!activeId) return;
    const interval = setInterval(() => {
      void loadMessages(activeId, true);
    }, 30_000);
    return () => clearInterval(interval);
  }, [activeId, loadMessages]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`messages:${traderId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `trader_id=eq.${traderId}`,
        },
        async (payload) => {
          const conversationId = String(payload.new.conversation_id);

          if (conversationId === activeId) {
            void loadMessages(conversationId, true);
            return;
          }

          const known = conversationRowsRef.current.some(
            (c) => c.id === conversationId,
          );

          if (known) {
            setConversationRows((current) =>
              current.map((c) =>
                c.id === conversationId
                  ? {
                      ...c,
                      lastMessage: String(payload.new.body),
                      lastMessageAt: String(payload.new.created_at),
                      unread: true,
                    }
                  : c,
              ),
            );
          } else {
            // Unknown conversation — fetch it and prepend to list.
            const { data } = await supabase
              .from("conversations")
              .select("id, type, title, last_message_at, last_message_preview")
              .eq("id", conversationId)
              .maybeSingle();

            if (data) {
              setConversationRows((current) => {
                if (current.some((c) => c.id === data.id)) return current;
                return [
                  {
                    id: data.id,
                    type: data.type as ConversationSummary["type"],
                    title: data.title ?? "Conversation",
                    lastMessageAt: data.last_message_at ?? null,
                    lastMessage:
                      data.last_message_preview ?? String(payload.new.body),
                    unread: true,
                    postPolicy: "mentors_only",
                    createdBy: userId,
                    isAllStudents: false,
                  },
                  ...current,
                ];
              });
            }
          }
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [activeId, loadMessages, traderId]);

  // Live updates for the open chat: edits, deletes, pins, reactions and
  // poll votes refresh it within a moment (several changes at once are
  // batched into one refresh).
  useEffect(() => {
    if (!activeId) return;
    const supabase = createClient();
    const refresh = () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = setTimeout(() => {
        void loadMessages(activeId, true);
      }, 400);
    };
    const filter = `conversation_id=eq.${activeId}`;
    const channel = supabase
      .channel(`live:${activeId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "messages", filter },
        refresh,
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "message_reactions", filter },
        refresh,
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "message_poll_votes", filter },
        refresh,
      )
      .subscribe();
    return () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [activeId, loadMessages]);

  // "typing…": a private channel per chat. The database only lets members
  // of that chat join it, so typing never shows outside the chat.
  useEffect(() => {
    if (!activeId) return;
    const supabase = createClient();
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;
    void (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled || !session) return;
      await supabase.realtime.setAuth(session.access_token);
      if (cancelled) return;
      channel = supabase
        .channel(`typing:${activeId}`, { config: { private: true } })
        .on("broadcast", { event: "typing" }, ({ payload }) => {
          const who = payload as { userId?: string; name?: string };
          if (!who.userId || who.userId === userId) return;
          setTypingNames((current) => ({
            ...current,
            [who.userId!]: { name: String(who.name ?? "Someone"), at: Date.now() },
          }));
        })
        .subscribe();
      typingChannelRef.current = channel;
    })();
    const sweep = setInterval(() => {
      setTypingNames((current) => {
        const now = Date.now();
        const next = Object.fromEntries(
          Object.entries(current).filter(([, entry]) => now - entry.at < 4000),
        );
        return Object.keys(next).length === Object.keys(current).length
          ? current
          : next;
      });
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(sweep);
      typingChannelRef.current = null;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [activeId, userId]);

  // Uploads each file straight to storage (so big videos work), then records
  // the message. The text goes with the first file, like a caption.
  async function postOne(
    body: string,
    file: File | null,
    extras: {
      replyToId?: string | null;
      mentionedUserIds?: string[];
      requiresAck?: boolean;
    } = {},
  ) {
    const clientMessageId = crypto.randomUUID();
    let attachment:
      | { path: string; name: string; mimeType: string; size: number }
      | undefined;
    if (file) {
      const mimeType = normalizeMimeType(file.type, file.name);
      const kind = attachmentKind(mimeType);
      if (!kind) {
        throw new Error(
          `${file.name} can't be sent. Send pictures, videos, voice notes, PDFs or Office documents.`,
        );
      }
      if (file.size > MAX_MESSAGE_FILE_BYTES) {
        throw new Error(`${file.name} is bigger than 50 MB.`);
      }
      if (!isKindAllowed(kind, settings, isMentorServer)) {
        throw new Error(
          kind === "document"
            ? "Documents are switched off in this group."
            : kind === "audio"
              ? "Voice notes are switched off in this group."
              : "Pictures and videos are switched off in this group.",
        );
      }
      const path = `${conversationTraderId}/${activeId}/${clientMessageId}/${safeStorageFileName(file.name)}`;
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from("message-attachments")
        .upload(path, file, {
          cacheControl: "3600",
          contentType: mimeType,
          upsert: false,
        });
      if (uploadError) {
        throw new Error(`${file.name} could not be uploaded. Please try again.`);
      }
      attachment = {
        path,
        name: file.name.slice(0, 255),
        mimeType,
        size: file.size,
      };
    }
    const response = await fetch("/api/messages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        conversationId: activeId,
        clientMessageId,
        body,
        attachment,
        ...extras,
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload.error ?? "The message could not be sent.");
    }
  }

  async function sendItems(body: string, files: File[]) {
    if (!activeId || (!body && !files.length)) return false;
    setSending(true);
    setError("");
    const extras = {
      replyToId: replyTo?.id ?? null,
      // Keep only mentions whose @Name is still in the text.
      mentionedUserIds: mentionIds.filter((id) => {
        const name = members?.find((member) => member.userId === id)?.fullName;
        return name ? body.includes(`@${name}`) : false;
      }),
      requiresAck: isMentorServer && requiresAck,
    };
    try {
      if (!files.length) {
        await postOne(body, null, extras);
      } else {
        for (const [index, file] of files.entries()) {
          setSendStatus(
            files.length > 1
              ? `Sending ${index + 1} of ${files.length}…`
              : "Sending…",
          );
          await postOne(index === 0 ? body : "", file, index === 0 ? extras : {});
        }
      }
      return true;
    } catch (sendError) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : "The message could not be sent.",
      );
      return false;
    } finally {
      setSending(false);
      setSendStatus("");
      await loadMessages(activeId, true);
      requestAnimationFrame(() => {
        const element = listRef.current;
        if (element) element.scrollTop = element.scrollHeight;
      });
    }
  }

  async function sendMessage(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (editing) {
      await saveEdit();
      return;
    }
    const body = draft.trim();
    const sent = await sendItems(body, pendingFiles);
    if (sent) {
      setDraft("");
      setPendingFiles([]);
      setReplyTo(null);
      setMentionIds([]);
      setMentionQuery(null);
      setRequiresAck(false);
    }
  }

  function startEdit(message: ConversationMessage) {
    setReplyTo(null);
    setPendingFiles([]);
    setEditing(message);
    setDraft(message.body);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function cancelEdit() {
    setEditing(null);
    setDraft("");
  }

  async function saveEdit() {
    if (!editing) return;
    const body = draft.trim();
    if (!body || body === editing.body) {
      cancelEdit();
      return;
    }
    const target = editing;
    setMessages((current) =>
      current.map((message) =>
        message.id === target.id
          ? { ...message, body, editedAt: new Date().toISOString() }
          : message,
      ),
    );
    cancelEdit();
    const ok = await runAction({ action: "edit", messageId: target.id, body });
    if (!ok && activeId) await loadMessages(activeId, true);
  }

  async function toggleStar(message: ConversationMessage) {
    setMessages((current) =>
      current.map((item) =>
        item.id === message.id ? { ...item, starred: !item.starred } : item,
      ),
    );
    setShared(null);
    if (!(await runAction({ action: "star", messageId: message.id })) && activeId) {
      await loadMessages(activeId, true);
    }
  }

  async function votePoll(message: ConversationMessage, optionIndex: number) {
    if (!message.poll) return;
    const mine = message.poll.options
      .map((option, index) => (option.mine ? index : -1))
      .filter((index) => index >= 0);
    const next = message.poll.allowMultiple
      ? mine.includes(optionIndex)
        ? mine.filter((index) => index !== optionIndex)
        : [...mine, optionIndex]
      : mine.includes(optionIndex)
        ? []
        : [optionIndex];
    setMessages((current) =>
      current.map((item) => {
        if (item.id !== message.id || !item.poll) return item;
        const hadVote = mine.length > 0;
        const hasVote = next.length > 0;
        return {
          ...item,
          poll: {
            ...item.poll,
            voterCount:
              item.poll.voterCount + (hasVote && !hadVote ? 1 : 0) - (!hasVote && hadVote ? 1 : 0),
            options: item.poll.options.map((option, index) => {
              const was = mine.includes(index);
              const now = next.includes(index);
              return {
                ...option,
                mine: now,
                count: option.count + (now && !was ? 1 : 0) - (!now && was ? 1 : 0),
              };
            }),
          },
        };
      }),
    );
    if (!(await runAction({ action: "vote", messageId: message.id, optionIndexes: next })) && activeId) {
      await loadMessages(activeId, true);
    }
  }

  async function createPoll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeConversation) return;
    const formData = new FormData(event.currentTarget);
    const options = pollOptions.map((option) => option.trim()).filter(Boolean);
    if (options.length < 2) {
      setError("A poll needs at least 2 options.");
      return;
    }
    setCreatingPoll(true);
    const ok = await runAction({
      action: "poll",
      conversationId: activeConversation.id,
      clientMessageId: crypto.randomUUID(),
      question: String(formData.get("question") ?? ""),
      options,
      allowMultiple: formData.get("allowMultiple") === "on",
    });
    setCreatingPoll(false);
    if (ok) {
      setPollOpen(false);
      setPollOptions(["", ""]);
      await loadMessages(activeConversation.id);
    }
  }

  async function setMemberAdmin(member: GroupMember, isAdmin: boolean) {
    if (!activeConversation) return;
    setMembers((current) =>
      (current ?? []).map((item) =>
        item.userId === member.userId ? { ...item, isAdmin } : item,
      ),
    );
    const ok = await runAction({
      action: "admin",
      conversationId: activeConversation.id,
      userId: member.userId,
      isAdmin,
    });
    if (!ok) {
      setMembers((current) =>
        (current ?? []).map((item) =>
          item.userId === member.userId ? { ...item, isAdmin: !isAdmin } : item,
        ),
      );
    }
  }

  function sendTyping() {
    const channel = typingChannelRef.current;
    const now = Date.now();
    if (!channel || now - lastTypingSentRef.current < 2500) return;
    lastTypingSentRef.current = now;
    const me = members?.find((member) => member.isYou);
    void channel.send({
      type: "broadcast",
      event: "typing",
      payload: { userId, name: me?.fullName ?? "Someone" },
    });
  }

  function onDraftChange(value: string, caret: number) {
    setDraft(value);
    if (value.trim()) sendTyping();
    const match = /(^|\s)@([^@\n]{0,30})$/.exec(value.slice(0, caret));
    setMentionQuery(match ? match[2].toLowerCase() : null);
  }

  function insertMention(member: GroupMember) {
    const element = textareaRef.current;
    const caret = element?.selectionStart ?? draft.length;
    const before = draft.slice(0, caret).replace(/@([^@\n]{0,30})$/, "");
    const after = draft.slice(caret);
    const next = `${before}@${member.fullName} ${after}`;
    setDraft(next);
    setMentionIds((current) =>
      current.includes(member.userId) ? current : [...current, member.userId],
    );
    setMentionQuery(null);
    requestAnimationFrame(() => {
      element?.focus();
      const position = before.length + member.fullName.length + 2;
      element?.setSelectionRange(position, position);
    });
  }

  const mentionOptions =
    mentionQuery === null
      ? []
      : (members ?? [])
          .filter(
            (member) =>
              !member.isYou &&
              member.fullName.toLowerCase().includes(mentionQuery),
          )
          .slice(0, 6);

  function renderBody(message: ConversationMessage) {
    const names = (message.mentionedUserIds ?? [])
      .map((id) =>
        id === userId
          ? (members?.find((member) => member.isYou)?.fullName ?? null)
          : (members?.find((member) => member.userId === id)?.fullName ?? null),
      )
      .filter((name): name is string => Boolean(name))
      .sort((a, b) => b.length - a.length);
    if (!names.length) return linkify(message.body, "b");
    const escaped = names.map((name) =>
      name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    );
    const pattern = new RegExp(`(@(?:${escaped.join("|")}))`, "g");
    return message.body.split(pattern).map((part, index) =>
      index % 2 === 1 ? (
        <span className={styles.mention} key={index}>
          {part}
        </span>
      ) : (
        linkify(part, `p${index}`)
      ),
    );
  }

  function linkify(text: string, keyPrefix: string) {
    const parts = splitByLinks(text);
    if (parts.every((part) => !part.url)) return text;
    return parts.map((part, index) =>
      part.url ? (
        <a
          className={styles.inlineLink}
          href={part.url}
          key={`${keyPrefix}-${index}`}
          rel="noopener noreferrer nofollow"
          target="_blank"
        >
          {part.text}
        </a>
      ) : (
        part.text
      ),
    );
  }

  async function runAction(payload: Record<string, unknown>) {
    setError("");
    const response = await fetch("/api/messages/actions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(result.error ?? "That didn't work. Please try again.");
      return false;
    }
    return true;
  }

  async function togglePin(message: ConversationMessage) {
    if (await runAction({ action: "pin", messageId: message.id, pinned: !message.pinned })) {
      if (activeId) await loadMessages(activeId, true);
    }
  }

  async function acknowledge(messageId: string) {
    setMessages((current) =>
      current.map((message) =>
        message.id === messageId ? { ...message, ackedByMe: true } : message,
      ),
    );
    if (!(await runAction({ action: "ack", messageId })) && activeId) {
      await loadMessages(activeId, true);
    }
  }

  async function toggleMute() {
    if (!activeConversation) return;
    const next = !isMuted;
    setIsMuted(next);
    if (await runAction({ action: "mute", conversationId: activeConversation.id, muted: next })) {
      setConversationRows((current) =>
        current.map((conversation) =>
          conversation.id === activeConversation.id
            ? { ...conversation, isMuted: next }
            : conversation,
        ),
      );
    } else {
      setIsMuted(!next);
    }
  }

  async function openAckStatus(messageId: string) {
    setAckFor({ messageId, people: null });
    const response = await fetch(
      `/api/messages/seen?kind=ack&messageId=${encodeURIComponent(messageId)}`,
      { cache: "no-store" },
    );
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(payload.error ?? "Could not load who confirmed.");
      setAckFor(null);
      return;
    }
    setAckFor({ messageId, people: payload.people ?? [] });
  }

  const lightboxImages = useMemo(
    () =>
      messages.flatMap((message) =>
        message.deleted
          ? []
          : message.attachments
              .filter(
                (attachment) =>
                  attachment.url && attachmentKind(attachment.mimeType) === "image",
              )
              .map((attachment) => ({
                id: attachment.id,
                url: attachment.url as string,
                name: attachment.fileName,
                sender:
                  message.senderUserId === userId ? "You" : message.senderName,
                createdAt: message.createdAt,
              })),
      ),
    [messages, userId],
  );

  function openLightbox(attachmentId: string) {
    const index = lightboxImages.findIndex((image) => image.id === attachmentId);
    if (index >= 0) setLightbox(index);
  }

  useEffect(() => {
    if (lightbox === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightbox(null);
      if (event.key === "ArrowLeft")
        setLightbox((index) => (index === null ? null : Math.max(0, index - 1)));
      if (event.key === "ArrowRight")
        setLightbox((index) =>
          index === null ? null : Math.min(lightboxImages.length - 1, index + 1),
        );
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox, lightboxImages.length]);

  const typingList = Object.values(typingNames).map((entry) => entry.name);
  const typingLabel = typingList.length
    ? typingList.length === 1
      ? `${typingList[0]} is typing…`
      : typingList.length === 2
        ? `${typingList[0]} and ${typingList[1]} are typing…`
        : "Several people are typing…"
    : "";

  function jumpTo(messageId: string) {
    const element = document.getElementById(`message-${messageId}`);
    if (!element || !listRef.current) return;
    listRef.current.scrollTop =
      element.offsetTop - listRef.current.offsetTop - 40;
    element.classList.add(styles.flash);
    setTimeout(() => element.classList.remove(styles.flash), 1200);
  }

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    setError("");
    const next: File[] = [];
    for (const file of Array.from(list)) {
      const kind = attachmentKind(normalizeMimeType(file.type, file.name));
      if (!kind) {
        setError(`${file.name} can't be sent here.`);
        continue;
      }
      if (file.size > MAX_MESSAGE_FILE_BYTES) {
        setError(`${file.name} is bigger than 50 MB.`);
        continue;
      }
      if (!isKindAllowed(kind, settings, isMentorServer)) {
        setError(`${file.name}: that kind of file is switched off in this group.`);
        continue;
      }
      next.push(file);
    }
    setPendingFiles((current) => [...current, ...next].slice(0, 10));
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function stopRecordTimer() {
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    recordTimerRef.current = null;
  }

  async function startRecording() {
    setError("");
    if (
      typeof window === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError("This browser can't record voice notes.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError("Allow the microphone to record a voice note.");
      return;
    }
    const preferred = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg;codecs=opus",
    ].find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(
      stream,
      preferred ? { mimeType: preferred } : undefined,
    );
    const chunks: Blob[] = [];
    discardRecordingRef.current = false;
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      stopRecordTimer();
      setRecording(false);
      recorderRef.current = null;
      if (discardRecordingRef.current || !chunks.length) return;
      const type = normalizeMimeType(recorder.mimeType || "audio/webm");
      const extension =
        type === "audio/mp4" ? "m4a" : type === "audio/ogg" ? "ogg" : "webm";
      const file = new File(
        [new Blob(chunks, { type })],
        `voice-note-${new Date().toISOString().replace(/[:.]/g, "-")}.${extension}`,
        { type },
      );
      void sendItems("", [file]);
    };
    recorderRef.current = recorder;
    recorder.start(250);
    setRecordSeconds(0);
    setRecording(true);
    recordTimerRef.current = setInterval(() => {
      setRecordSeconds((seconds) => {
        if (seconds + 1 >= MAX_VOICE_NOTE_SECONDS) {
          recorderRef.current?.stop();
        }
        return seconds + 1;
      });
    }, 1000);
  }

  function finishRecording(discard: boolean) {
    discardRecordingRef.current = discard;
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }

  useEffect(
    () => () => {
      discardRecordingRef.current = true;
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      stopRecordTimer();
    },
    [],
  );

  async function deleteMessage(messageId: string) {
    if (confirmDeleteId !== messageId) {
      setConfirmDeleteId(messageId);
      return;
    }
    setConfirmDeleteId(null);
    setError("");
    const response = await fetch("/api/messages", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messageId }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(payload.error ?? "The message could not be deleted.");
      return;
    }
    if (activeId) await loadMessages(activeId, true);
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeConversation) return;
    const formData = new FormData(event.currentTarget);
    const next: ConversationSettings = {
      postPolicy:
        formData.get("postPolicy") === "everyone" ? "everyone" : "mentors_only",
      allowPhotosVideos: formData.get("allowPhotosVideos") === "on",
      allowDocuments: formData.get("allowDocuments") === "on",
      allowVoiceNotes: formData.get("allowVoiceNotes") === "on",
      slowModeSeconds: 0,
      autoJoinNewStudents: formData.get("autoJoinNewStudents") === "on",
    };
    setSavingSettings(true);
    setError("");
    const response = await fetch("/api/conversations/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: activeConversation.id, ...next }),
    });
    const payload = await response.json().catch(() => ({}));
    setSavingSettings(false);
    if (!response.ok) {
      setError(payload.error ?? "Group settings could not be saved.");
      return;
    }
    if (
      Boolean(next.autoJoinNewStudents) !== Boolean(settings.autoJoinNewStudents) &&
      !(await runAction({
        action: "autojoin",
        conversationId: activeConversation.id,
        autoJoin: Boolean(next.autoJoinNewStudents),
      }))
    ) {
      return;
    }
    setSettings(next);
    setConversationRows((current) =>
      current.map((conversation) =>
        conversation.id === activeConversation.id
          ? { ...conversation, postPolicy: next.postPolicy }
          : conversation,
      ),
    );
    setCanPostServer(
      isMentorServer || isAdminServer || next.postPolicy === "everyone",
    );
    setSettingsOpen(false);
  }

  async function toggleReaction(messageId: string, emoji: string) {
    setPickerFor(null);
    setMessages((current) =>
      current.map((message) => {
        if (message.id !== messageId) return message;
        const reactions = [...(message.reactions ?? [])];
        const index = reactions.findIndex((entry) => entry.emoji === emoji);
        if (index === -1) {
          reactions.push({ emoji, count: 1, mine: true });
        } else {
          const entry = reactions[index];
          const count = entry.count + (entry.mine ? -1 : 1);
          if (count <= 0) reactions.splice(index, 1);
          else reactions[index] = { emoji, count, mine: !entry.mine };
        }
        return { ...message, reactions };
      }),
    );
    const response = await fetch("/api/messages/reactions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messageId, emoji }),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      setError(payload.error ?? "The reaction could not be saved.");
      if (activeId) void loadMessages(activeId, true);
    }
  }

  async function openSeenBy(messageId: string) {
    setSeenFor({ messageId, people: null });
    const response = await fetch(
      `/api/messages/seen?messageId=${encodeURIComponent(messageId)}`,
      { cache: "no-store" },
    );
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(payload.error ?? "Could not load who saw this message.");
      setSeenFor(null);
      return;
    }
    setSeenFor({ messageId, people: payload.seenBy ?? [] });
  }

  async function loadShared() {
    if (!activeConversation || sharedLoading) return;
    setSharedLoading(true);
    const response = await fetch(
      `/api/messages/media?conversationId=${encodeURIComponent(activeConversation.id)}`,
      { cache: "no-store" },
    );
    const payload = await response.json().catch(() => ({}));
    setSharedLoading(false);
    if (!response.ok) {
      setError(payload.error ?? "Media could not be loaded.");
      setShared({ media: [], docs: [], links: [], starred: [] });
      return;
    }
    setShared({
      media: payload.media ?? [],
      docs: payload.docs ?? [],
      links: payload.links ?? [],
      starred: payload.starred ?? [],
    });
  }

  function jumpToMessage(messageId: string) {
    setInfoOpen(false);
    window.setTimeout(() => {
      const node = document.getElementById(`message-${messageId}`);
      if (!node) return;
      node.scrollIntoView({ behavior: "smooth", block: "center" });
      node.classList.add(styles.flash);
      window.setTimeout(() => node.classList.remove(styles.flash), 1600);
    }, 50);
  }

  async function openGroupInfo() {
    if (!activeConversation) return;
    setInfoOpen(true);
    void loadShared();
    if (members) return;
    const response = await fetch(
      `/api/messages/members?conversationId=${encodeURIComponent(activeConversation.id)}`,
      { cache: "no-store" },
    );
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(payload.error ?? "Group info could not be loaded.");
      setMembers([]);
      return;
    }
    setMembers(payload.members ?? []);
  }

  async function createConversation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!createMode) return;
    setCreating(true);
    setError("");
    const formData = new FormData(event.currentTarget);
    const payload =
      createMode === "direct"
        ? { type: "direct", applicationId: formData.get("applicationId") }
        : {
            type: "group",
            title: formData.get("title"),
            applicationIds: formData.getAll("applicationIds[]"),
            allowStudentReplies: formData.get("allowStudentReplies") === "on",
          };

    const response = await fetch("/api/messages/conversations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    setCreating(false);
    if (!response.ok) {
      setError(result.error ?? "The conversation could not be created.");
      return;
    }

    // Build a local summary so the new conversation is immediately selectable.
    const newTitle =
      createMode === "direct"
        ? (students.find((s) => s.applicationId === formData.get("applicationId"))
            ?.fullName ?? "Student")
        : String(formData.get("title"));

    const newConversation: ConversationSummary = {
      id: result.conversationId,
      type: createMode,
      title: newTitle,
      lastMessageAt: null,
      lastMessage: null,
      unread: false,
      postPolicy:
        createMode === "group" &&
        formData.get("allowStudentReplies") === "on"
          ? "everyone"
          : "mentors_only",
      createdBy: userId,
      isAllStudents: false,
    };

    setConversationRows((prev) => [newConversation, ...prev]);
    setCreateMode(null);
    setActiveId(result.conversationId);
    // No router.refresh() — local state is the source of truth until next page load.
  }

  const canStartMentorConversation =
    mode === "student" &&
    studentApplicationId &&
    (workspaceMentors.length > 1 ||
      !conversationRows.some((conversation) => conversation.type === "direct"));

  async function startMentorConversation(mentorUserId?: string) {
    if (!studentApplicationId) return;

    if (workspaceMentors.length > 1 && !mentorUserId) {
      setMentorPickerOpen(true);
      return;
    }

    setCreating(true);
    setError("");
    setMentorPickerOpen(false);
    const payload: {
      type: "student_direct";
      applicationId: string;
      mentorUserId?: string;
    } = {
      type: "student_direct",
      applicationId: studentApplicationId,
    };
    if (mentorUserId) payload.mentorUserId = mentorUserId;

    const response = await fetch("/api/messages/conversations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    setCreating(false);
    if (!response.ok) {
      setError(result.error ?? "Could not start a conversation.");
      return;
    }
    setConversationRows((prev) => {
      if (prev.some((c) => c.id === result.conversationId)) return prev;
      const mentorName =
        workspaceMentors.find((mentor) => mentor.userId === mentorUserId)
          ?.fullName ?? "Academy support";
      return [
        {
          id: result.conversationId,
          type: "direct" as const,
          title: workspaceMentors.length > 1 ? mentorName : "Academy support",
          lastMessageAt: null,
          lastMessage: null,
          unread: false,
          postPolicy: "mentors_only",
          createdBy: userId,
          isAllStudents: false,
        },
        ...prev,
      ];
    });
    setActiveId(result.conversationId);
  }

  async function openAttachment(attachmentId: string) {
    setError("");
    const response = await fetch(
      `/api/messages/attachments/${attachmentId}`,
    );
    const payload = await response.json();
    if (!response.ok || !payload.url) {
      setError(payload.error ?? "The attachment could not be opened.");
      return;
    }
    window.open(payload.url, "_blank", "noopener,noreferrer");
  }

  useEffect(() => {
    void fetch(`/api/signals/today?traderId=${encodeURIComponent(traderId)}`)
      .then((response) => response.json())
      .then((payload: { signal: DailySignalSummary | null }) => {
        setTodaySignal(payload.signal ?? null);
      })
      .catch(() => undefined);
  }, [traderId]);

  async function postSignal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPostingSignal(true);
    setError("");
    const formData = new FormData(event.currentTarget);
    const response = await fetch("/api/signals", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: formData.get("title"),
        body: formData.get("body"),
      }),
    });
    const payload = await response.json();
    setPostingSignal(false);
    if (!response.ok) {
      setError(payload.error ?? "The signal could not be posted.");
      return;
    }
    setSignalModalOpen(false);
    const signalResponse = await fetch(
      `/api/signals/today?traderId=${encodeURIComponent(traderId)}`,
    );
    const signalPayload = await signalResponse.json();
    setTodaySignal(signalPayload.signal ?? null);
    if (signalPayload.signal?.conversationId) {
      setActiveId(signalPayload.signal.conversationId);
      void loadMessages(signalPayload.signal.conversationId);
    }
    router.refresh();
  }

  function conversationDisplayTitle(conversation: ConversationSummary) {
    if (mode === "student" && conversation.type === "direct") {
      return "Academy support";
    }
    if (conversation.type === "announcement") {
      return `${conversation.title} (Legacy)`;
    }
    if (conversation.isAllStudents) {
      return "All Students";
    }
    return conversation.title;
  }

  const isGroup = activeConversation?.type === "group";
  const canManageSettings = mode === "mentor" && isMentorServer && isGroup;
  const canPost = Boolean(activeConversation && canPostServer);
  const fileAccept = acceptList(settings, isMentorServer);
  const canAttach =
    isMentorServer || settings.allowPhotosVideos || settings.allowDocuments;
  const canRecord = isMentorServer || settings.allowVoiceNotes;
  const groupRules = isGroup
    ? [
        settings.postPolicy === "everyone"
          ? "Everyone can send messages"
          : "Only mentors can send messages",
        ...(settings.postPolicy === "everyone"
          ? [
              settings.allowPhotosVideos
                ? "Students can send pictures and videos"
                : "Students can't send pictures or videos",
              settings.allowDocuments
                ? "Students can send documents"
                : "Students can't send documents",
              settings.allowVoiceNotes
                ? "Students can send voice notes"
                : "Students can't send voice notes",
            ]
          : []),
      ]
    : [];

  return (
    <div className={styles.workspace}>
      <aside className={styles.sidebar}>
        <div className={styles.sidebarHeading}>
          <div>
            <span>Academy communication</span>
            <h2>Messages</h2>
          </div>
          {mode === "mentor" ? (
            <button
              aria-label="New direct conversation"
              onClick={() => setCreateMode("direct")}
              type="button"
            >
              <Plus size={18} />
            </button>
          ) : null}
        </div>
        <div className={styles.search}>
          <Search size={16} />
          <input
            aria-label="Search conversations"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search conversations"
            type="search"
            value={search}
          />
        </div>
        {mode === "mentor" ? (
          <button
            className={styles.announcementButton}
            onClick={() => setSignalModalOpen(true)}
            type="button"
          >
            <TrendingUp size={15} /> Post signal
          </button>
        ) : null}
        {mode === "mentor" ? (
          <button
            className={styles.announcementButton}
            onClick={() => setCreateMode("group")}
            type="button"
          >
            <UsersRound size={15} /> New group conversation
          </button>
        ) : null}
        {todaySignal ? (
          <button
            className={styles.announcementButton}
            onClick={() => {
              const targetId =
                todaySignal.conversationId ?? allStudentsConversationId;
              if (targetId) setActiveId(targetId);
            }}
            type="button"
          >
            <TrendingUp size={15} />
            <span>
              <strong>Today&apos;s signal</strong>
              <small>{todaySignal.title}</small>
            </span>
          </button>
        ) : null}
        {canStartMentorConversation ? (
          <button
            className={styles.announcementButton}
            disabled={creating}
            onClick={() => void startMentorConversation()}
            type="button"
          >
            {creating ? (
              <Loader2 className={styles.spin} size={15} />
            ) : (
              <MessageCircle size={15} />
            )}
            {workspaceMentors.length > 1
              ? "Message a mentor"
              : "Message your mentor"}
          </button>
        ) : null}
        <div className={styles.conversations}>
          {visibleConversations.map((conversation) => (
            <button
              className={conversation.id === activeId ? styles.active : ""}
              key={conversation.id}
              onClick={() => setActiveId(conversation.id)}
              type="button"
            >
              <span className={styles.conversationIcon}>
                {conversation.type === "announcement" ? (
                  <Bell size={17} />
                ) : conversation.type === "group" ? (
                  <UsersRound size={17} />
                ) : (
                  <MessageCircle size={17} />
                )}
              </span>
              <span>
                <strong>{conversationDisplayTitle(conversation)}</strong>
                <small>
                  {conversation.lastMessage ?? "No messages yet"}
                </small>
              </span>
              {conversation.isMuted ? (
                <BellOff aria-label="Muted" className={styles.mutedIcon} size={13} />
              ) : null}
              {conversation.unread ? (
                <span className={styles.unread} aria-label="Unread messages" />
              ) : null}
            </button>
          ))}
          {!visibleConversations.length ? (
            <div className={styles.emptyConversations}>
              <MessageCircle size={25} />
              <p>No conversations yet.</p>
            </div>
          ) : null}
        </div>
      </aside>

      <section className={styles.thread}>
        {activeConversation ? (
          <>
            <header className={styles.threadHeader}>
              <div>
                <span>{activeConversation.type}</span>
                <h2>{conversationDisplayTitle(activeConversation)}</h2>
              </div>
              <div className={styles.threadHeaderActions}>
                {activeConversation.type !== "announcement" ? (
                  <button
                    aria-label={isMuted ? "Unmute chat" : "Mute chat"}
                    className={styles.headerButton}
                    onClick={() => void toggleMute()}
                    title={
                      isMuted
                        ? "Muted: no notifications. Click to unmute."
                        : "Mute this chat"
                    }
                    type="button"
                  >
                    {isMuted ? <BellOff size={15} /> : <Bell size={15} />}
                    {isMuted ? "Muted" : "Mute"}
                  </button>
                ) : null}
                {isGroup ? (
                  <button
                    className={styles.headerButton}
                    onClick={() => void openGroupInfo()}
                    type="button"
                  >
                    <Info size={15} /> Group info
                  </button>
                ) : null}
                {canManageSettings ? (
                  <button
                    className={styles.headerButton}
                    onClick={() => setSettingsOpen(true)}
                    type="button"
                  >
                    <Settings size={15} /> Group settings
                  </button>
                ) : null}
                <small>
                  {activeConversation.type === "announcement"
                    ? "Legacy read-only channel"
                    : activeConversation.type === "direct"
                      ? "Private chat"
                      : settings.postPolicy === "everyone"
                        ? "Everyone can send"
                        : "Only mentors can send"}
                </small>
              </div>
            </header>
            <div className={styles.threadSearch}>
              <Search size={14} />
              <input
                aria-label="Search messages"
                onChange={(event) => setThreadSearch(event.target.value)}
                placeholder="Search messages…"
                type="search"
                value={threadSearch}
              />
            </div>
            {pinned.length ? (
              <div className={styles.pinnedBar}>
                {pinned.map((item) => (
                  <div key={item.id}>
                    <button onClick={() => jumpTo(item.id)} type="button">
                      <Pin size={12} />
                      <span>
                        <strong>{item.senderName}</strong> {item.body}
                      </span>
                    </button>
                    {isMentorServer ? (
                      <button
                        aria-label="Unpin"
                        className={styles.unpinButton}
                        onClick={() =>
                          void runAction({
                            action: "pin",
                            messageId: item.id,
                            pinned: false,
                          }).then((ok) => {
                            if (ok && activeId) void loadMessages(activeId, true);
                          })
                        }
                        type="button"
                      >
                        <PinOff size={12} />
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
            <div className={styles.messageList} ref={listRef}>
              {loading ? (
                <div className={styles.loading}>
                  <Loader2 className={styles.spin} size={24} />
                </div>
              ) : visibleMessages.length ? (
                visibleMessages.map((message) => {
                  const own = message.senderUserId === userId;
                  const showBody =
                    !message.deleted &&
                    !(
                      message.attachments.length &&
                      PLACEHOLDER_BODIES.has(message.body)
                    );
                  const canModerate = isMentorServer || isAdminServer;
                  const canDelete =
                    !message.deleted && (own || canModerate);
                  const canEdit =
                    own &&
                    !message.deleted &&
                    !message.poll &&
                    !message.attachments.length &&
                    Date.now() - new Date(message.createdAt).getTime() <
                      EDIT_WINDOW_MS;
                  return (
                    <article
                      className={own ? styles.ownMessage : ""}
                      id={`message-${message.id}`}
                      key={message.id}
                    >
                      <div>
                        <strong
                          className={styles.senderName}
                          style={own ? undefined : ({ "--sender-colour": personColour(message.senderUserId) } as CSSProperties)}
                        >
                          {own ? "You" : message.senderName}
                          {message.pinned ? (
                            <Pin className={styles.pinnedMark} size={10} />
                          ) : null}
                          {message.starred ? (
                            <Star className={styles.starMark} size={10} />
                          ) : null}
                        </strong>
                        <time>
                          {new Intl.DateTimeFormat("en", {
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                            month: "short",
                          }).format(new Date(message.createdAt))}
                        </time>
                        {message.editedAt && !message.deleted ? (
                          <em className={styles.editedMark}>edited</em>
                        ) : null}
                        {isMentorServer &&
                        own &&
                        !message.deleted &&
                        typeof message.seenCount === "number" ? (
                          <button
                            className={styles.seenButton}
                            onClick={() => void openSeenBy(message.id)}
                            title="Seen by"
                            type="button"
                          >
                            <Eye size={11} /> {message.seenCount}
                          </button>
                        ) : null}
                        {!message.deleted ? (
                          <span className={styles.messageActions}>
                            <button
                              aria-label="Reply"
                              onClick={() => {
                                setReplyTo(message);
                                textareaRef.current?.focus();
                              }}
                              title="Reply"
                              type="button"
                            >
                              <CornerUpLeft size={12} />
                            </button>
                            <button
                              aria-label="React"
                              onClick={() =>
                                setPickerFor((current) =>
                                  current === message.id ? null : message.id,
                                )
                              }
                              title="React"
                              type="button"
                            >
                              <SmilePlus size={12} />
                            </button>
                            <button
                              aria-label={message.starred ? "Unstar" : "Star"}
                              onClick={() => void toggleStar(message)}
                              title={message.starred ? "Unstar" : "Star"}
                              type="button"
                            >
                              <Star
                                fill={message.starred ? "currentColor" : "none"}
                                size={12}
                              />
                            </button>
                            {canEdit ? (
                              <button
                                aria-label="Edit"
                                onClick={() => startEdit(message)}
                                title="Edit (15 min)"
                                type="button"
                              >
                                <Pencil size={12} />
                              </button>
                            ) : null}
                            {canModerate ? (
                              <button
                                aria-label={message.pinned ? "Unpin" : "Pin"}
                                onClick={() => void togglePin(message)}
                                title={message.pinned ? "Unpin" : "Pin to top"}
                                type="button"
                              >
                                {message.pinned ? (
                                  <PinOff size={12} />
                                ) : (
                                  <Pin size={12} />
                                )}
                              </button>
                            ) : null}
                          </span>
                        ) : null}
                        {canDelete ? (
                          <button
                            aria-label="Delete message"
                            className={styles.deleteButton}
                            onClick={() => void deleteMessage(message.id)}
                            type="button"
                          >
                            <Trash2 size={13} />
                            {confirmDeleteId === message.id ? "Delete?" : null}
                          </button>
                        ) : null}
                      </div>
                      {message.deleted ? (
                        <p className={styles.deletedMessage}>
                          This message was deleted
                        </p>
                      ) : null}
                      {message.replyTo && !message.deleted ? (
                        <button
                          className={styles.replyQuote}
                          onClick={() => jumpTo(message.replyTo!.id)}
                          type="button"
                        >
                          <strong>{message.replyTo.senderName}</strong>
                          <span>{message.replyTo.body}</span>
                        </button>
                      ) : null}
                      {message.poll && !message.deleted ? (
                        <div className={styles.poll}>
                          <strong>
                            <BarChart3 size={13} /> {message.poll.question}
                          </strong>
                          <small>
                            {message.poll.allowMultiple
                              ? "Choose one or more"
                              : "Choose one"}
                          </small>
                          {message.poll.options.map((option, index) => {
                            const percent = message.poll!.voterCount
                              ? Math.round(
                                  (option.count / message.poll!.voterCount) * 100,
                                )
                              : 0;
                            return (
                              <button
                                aria-pressed={option.mine}
                                className={
                                  option.mine
                                    ? `${styles.pollOption} ${styles.pollOptionMine}`
                                    : styles.pollOption
                                }
                                key={index}
                                onClick={() => void votePoll(message, index)}
                                type="button"
                              >
                                <span
                                  className={styles.pollBar}
                                  style={{ width: `${percent}%` }}
                                />
                                <span className={styles.pollCheck}>
                                  {option.mine ? "✓" : ""}
                                </span>
                                <span className={styles.pollText}>
                                  {option.text}
                                </span>
                                <span className={styles.pollCount}>
                                  {option.count}
                                </span>
                              </button>
                            );
                          })}
                          <small>
                            {message.poll.voterCount}{" "}
                            {message.poll.voterCount === 1 ? "vote" : "votes"}
                          </small>
                        </div>
                      ) : showBody ? (
                        <p>{renderBody(message)}</p>
                      ) : null}
                      {message.attachments.map((attachment) => {
                        const kind = attachmentKind(attachment.mimeType);
                        if (attachment.url && kind === "image") {
                          return (
                            <button
                              aria-label={`Open ${attachment.fileName}`}
                              className={styles.mediaLink}
                              key={attachment.id}
                              onClick={() => openLightbox(attachment.id)}
                              type="button"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                alt={attachment.fileName}
                                className={styles.mediaImage}
                                loading="lazy"
                                src={attachment.url}
                              />
                            </button>
                          );
                        }
                        if (attachment.url && kind === "video") {
                          return (
                            <video
                              className={styles.mediaVideo}
                              controls
                              key={attachment.id}
                              playsInline
                              preload="metadata"
                              src={attachment.url}
                            />
                          );
                        }
                        if (attachment.url && kind === "audio") {
                          return (
                            <div className={styles.voiceNote} key={attachment.id}>
                              <Mic size={15} />
                              <audio
                                controls
                                preload="metadata"
                                src={attachment.url}
                              />
                            </div>
                          );
                        }
                        return (
                          <button
                            className={styles.documentCard}
                            key={attachment.id}
                            onClick={() => openAttachment(attachment.id)}
                            type="button"
                          >
                            <FileText size={13} />
                            <strong>{attachment.fileName}</strong>
                            <small>
                              {attachment.fileSize
                                ? formatFileSize(attachment.fileSize)
                                : "Open"}
                            </small>
                          </button>
                        );
                      })}
                      {message.requiresAck ? (
                        <div className={styles.ackRow}>
                          {isMentorServer ? (
                            <button
                              className={styles.ackStatus}
                              onClick={() => void openAckStatus(message.id)}
                              type="button"
                            >
                              <CheckCheck size={12} /> Got it:{" "}
                              {message.ackCount ?? 0} of {message.ackTotal ?? 0}
                            </button>
                          ) : message.ackedByMe ? (
                            <span className={styles.ackDone}>
                              <CheckCheck size={12} /> You confirmed
                            </span>
                          ) : (
                            <button
                              className={styles.ackButton}
                              onClick={() => void acknowledge(message.id)}
                              type="button"
                            >
                              <CheckCheck size={12} /> Got it
                            </button>
                          )}
                        </div>
                      ) : null}
                      {!message.deleted &&
                      ((message.reactions ?? []).length ||
                        pickerFor === message.id) ? (
                        <div className={styles.messageFooter}>
                          {(message.reactions ?? []).map((reaction) => (
                            <button
                              className={
                                reaction.mine
                                  ? `${styles.reactionChip} ${styles.reactionMine}`
                                  : styles.reactionChip
                              }
                              key={reaction.emoji}
                              onClick={() =>
                                void toggleReaction(message.id, reaction.emoji)
                              }
                              type="button"
                            >
                              {reaction.emoji} {reaction.count}
                            </button>
                          ))}
                          {pickerFor === message.id ? (
                            <div className={styles.reactionPicker}>
                              {MESSAGE_REACTIONS.map((emoji) => (
                                <button
                                  aria-label={`React ${emoji}`}
                                  key={emoji}
                                  onClick={() =>
                                    void toggleReaction(message.id, emoji)
                                  }
                                  type="button"
                                >
                                  {emoji}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </article>
                  );
                })
              ) : (
                <div className={styles.emptyThread}>
                  <MessageCircle size={30} />
                  <h3>Start the conversation</h3>
                  <p>Messages and shared files will appear here in realtime.</p>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
            {typingLabel ? (
              <p className={styles.typingLine}>{typingLabel}</p>
            ) : null}
            {error ? <p className={styles.error}>{error}</p> : null}
            {canPost && recording ? (
              <div className={styles.recorder}>
                <span className={styles.recordDot} />
                <strong>Recording {formatDuration(recordSeconds)}</strong>
                <button
                  onClick={() => finishRecording(true)}
                  type="button"
                >
                  <X size={16} /> Cancel
                </button>
                <button
                  className={styles.recordSend}
                  onClick={() => finishRecording(false)}
                  type="button"
                >
                  <Square size={14} /> Stop and send
                </button>
              </div>
            ) : canPost ? (
              <form
                className={styles.composer}
                onSubmit={sendMessage}
                ref={formRef}
              >
                {editing ? (
                  <div className={styles.replyBar}>
                    <Pencil size={13} />
                    <span>
                      <strong>Editing message</strong>
                      <small>{editing.body.slice(0, 120)}</small>
                    </span>
                    <button
                      aria-label="Cancel edit"
                      onClick={cancelEdit}
                      type="button"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ) : null}
                {replyTo ? (
                  <div className={styles.replyBar}>
                    <CornerUpLeft size={13} />
                    <span>
                      <strong>
                        Replying to{" "}
                        {replyTo.senderUserId === userId
                          ? "yourself"
                          : replyTo.senderName}
                      </strong>
                      <small>
                        {replyTo.attachments.length &&
                        PLACEHOLDER_BODIES.has(replyTo.body)
                          ? replyTo.body
                          : replyTo.body.slice(0, 120)}
                      </small>
                    </span>
                    <button
                      aria-label="Cancel reply"
                      onClick={() => setReplyTo(null)}
                      type="button"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ) : null}
                {mentionOptions.length ? (
                  <div className={styles.mentionMenu}>
                    {mentionOptions.map((member) => (
                      <button
                        key={member.userId}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          insertMention(member);
                        }}
                        type="button"
                      >
                        @{member.fullName}
                        {member.isMentor ? <small>Mentor</small> : null}
                      </button>
                    ))}
                  </div>
                ) : null}
                {pendingFiles.length ? (
                  <div className={styles.pendingFiles}>
                    {pendingFiles.map((file, index) => (
                      <span key={`${file.name}-${index}`}>
                        <FileText size={13} />
                        {file.name}
                        <small>{formatFileSize(file.size)}</small>
                        <button
                          aria-label={`Remove ${file.name}`}
                          onClick={() =>
                            setPendingFiles((current) =>
                              current.filter((_, i) => i !== index),
                            )
                          }
                          type="button"
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : null}
                <textarea
                  aria-label="Message"
                  maxLength={5000}
                  name="body"
                  onChange={(event) =>
                    onDraftChange(
                      event.target.value,
                      event.target.selectionStart ?? event.target.value.length,
                    )
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      if (mentionOptions.length) {
                        insertMention(mentionOptions[0]);
                      } else if (!sending) {
                        void sendMessage();
                      }
                    }
                    if (event.key === "Escape") {
                      setMentionQuery(null);
                      setReplyTo(null);
                      if (editing) cancelEdit();
                    }
                  }}
                  placeholder={
                    pendingFiles.length
                      ? "Add a caption..."
                      : isGroup
                        ? "Write a message... (@ to mention)"
                        : "Write a message..."
                  }
                  ref={textareaRef}
                  rows={1}
                  value={draft}
                />
                {(isMentorServer || isAdminServer) && isGroup && !editing ? (
                  <button
                    aria-label="Create a poll"
                    className={styles.micButton}
                    onClick={() => setPollOpen(true)}
                    title="Create a poll"
                    type="button"
                  >
                    <BarChart3 size={17} />
                  </button>
                ) : null}
                {isMentorServer && isGroup ? (
                  <button
                    aria-label="Ask everyone to tap Got it"
                    aria-pressed={requiresAck}
                    className={
                      requiresAck
                        ? `${styles.micButton} ${styles.ackToggleOn}`
                        : styles.micButton
                    }
                    onClick={() => setRequiresAck((value) => !value)}
                    title={
                      requiresAck
                        ? "Students will be asked to tap Got it"
                        : "Ask students to tap Got it"
                    }
                    type="button"
                  >
                    <CheckCheck size={17} />
                  </button>
                ) : null}
                {canAttach ? (
                  <label title="Send pictures, videos or documents">
                    <FileUp size={18} />
                    <input
                      accept={fileAccept}
                      multiple
                      onChange={(event) => addFiles(event.target.files)}
                      ref={fileInputRef}
                      type="file"
                    />
                  </label>
                ) : null}
                {canRecord ? (
                  <button
                    aria-label="Record a voice note"
                    className={styles.micButton}
                    disabled={sending}
                    onClick={() => void startRecording()}
                    title="Record a voice note"
                    type="button"
                  >
                    <Mic size={18} />
                  </button>
                ) : null}
                <button
                  aria-label="Send"
                  className={styles.sendButton}
                  disabled={sending}
                  title={sending && sendStatus ? sendStatus : "Send"}
                  type="submit"
                >
                  {sending ? (
                    <Loader2 className={styles.spin} size={17} />
                  ) : (
                    <Send size={17} />
                  )}
                </button>
              </form>
            ) : (
              <p className={styles.readOnly}>
                {activeConversation.type === "announcement"
                  ? "This is a legacy read-only announcement channel."
                  : "Only mentors and group admins can send messages in this group."}
              </p>
            )}
          </>
        ) : (
          <div className={styles.noThread}>
            <MessageCircle size={38} />
            <h2>Your academy inbox</h2>
            <p>Select a conversation to view messages.</p>
          </div>
        )}
      </section>

      {mentorPickerOpen ? (
        <div className={styles.modalOverlay}>
          <div className={styles.modal}>
            <header>
              <div>
                <span>New conversation</span>
                <h2>Choose a mentor</h2>
              </div>
              <button
                aria-label="Close"
                onClick={() => setMentorPickerOpen(false)}
                type="button"
              >
                <X size={18} />
              </button>
            </header>
            <div className={styles.conversations}>
              {workspaceMentors.map((mentor) => (
                <button
                  key={mentor.userId}
                  onClick={() => void startMentorConversation(mentor.userId)}
                  type="button"
                >
                  <span className={styles.conversationIcon}>
                    <MessageCircle size={17} />
                  </span>
                  <span>
                    <strong>{mentor.fullName}</strong>
                    <small>{mentor.role === "owner" ? "Owner" : "Mentor"}</small>
                  </span>
                </button>
              ))}
            </div>
            {error ? <p className={styles.error}>{error}</p> : null}
          </div>
        </div>
      ) : null}

      {createMode ? (
        <div className={styles.modalOverlay}>
          <form className={styles.modal} onSubmit={createConversation}>
            <header>
              <div>
                <span>New conversation</span>
                <h2>
                  {createMode === "direct"
                    ? "Message a student"
                    : "Create group conversation"}
                </h2>
              </div>
              <button
                aria-label="Close"
                onClick={() => setCreateMode(null)}
                type="button"
              >
                <X size={18} />
              </button>
            </header>
            {createMode === "direct" ? (
              <label>
                Verified student
                <select name="applicationId" required>
                  <option value="">Select a student</option>
                  {students.map((student) => (
                    <option
                      key={student.applicationId}
                      value={student.applicationId}
                    >
                      {student.fullName}
                      {student.email ? ` - ${student.email}` : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <label>
                  Group name
                  <input
                    maxLength={160}
                    name="title"
                    placeholder="Study Group A"
                    required
                  />
                </label>
                <label>
                  Add students
                  <select
                    multiple
                    name="applicationIds[]"
                    required
                    size={Math.min(students.length || 4, 6)}
                  >
                    {students.map((student) => (
                      <option
                        key={student.applicationId}
                        value={student.applicationId}
                      >
                        {student.fullName}
                        {student.email ? ` — ${student.email}` : ""}
                      </option>
                    ))}
                  </select>
                  <small>Hold Ctrl / Cmd to select multiple</small>
                </label>
                <label className={styles.checkboxLabel}>
                  <input name="allowStudentReplies" type="checkbox" />
                  Allow students to post
                </label>
              </>
            )}
            {error ? <p className={styles.error}>{error}</p> : null}
            <button disabled={creating} type="submit">
              {creating ? (
                <Loader2 className={styles.spin} size={17} />
              ) : (
                <Plus size={17} />
              )}
              Create conversation
            </button>
          </form>
        </div>
      ) : null}

      {settingsOpen && activeConversation ? (
        <div className={styles.modalOverlay}>
          <form className={styles.modal} onSubmit={saveSettings}>
            <header>
              <div>
                <span>{conversationDisplayTitle(activeConversation)}</span>
                <h2>Group settings</h2>
              </div>
              <button
                aria-label="Close"
                onClick={() => setSettingsOpen(false)}
                type="button"
              >
                <X size={18} />
              </button>
            </header>
            <fieldset className={styles.settingsGroup}>
              <legend>Who can send messages</legend>
              <label className={styles.checkboxLabel}>
                <input
                  defaultChecked={settings.postPolicy === "everyone"}
                  name="postPolicy"
                  type="radio"
                  value="everyone"
                />
                Everyone in the group
              </label>
              <label className={styles.checkboxLabel}>
                <input
                  defaultChecked={settings.postPolicy !== "everyone"}
                  name="postPolicy"
                  type="radio"
                  value="mentors_only"
                />
                Only mentors
              </label>
            </fieldset>
            <fieldset className={styles.settingsGroup}>
              <legend>What students can send</legend>
              <label className={styles.checkboxLabel}>
                <input
                  defaultChecked={settings.allowPhotosVideos}
                  name="allowPhotosVideos"
                  type="checkbox"
                />
                Pictures and videos
              </label>
              <label className={styles.checkboxLabel}>
                <input
                  defaultChecked={settings.allowDocuments}
                  name="allowDocuments"
                  type="checkbox"
                />
                Documents (PDF, Word, Excel, PowerPoint)
              </label>
              <label className={styles.checkboxLabel}>
                <input
                  defaultChecked={settings.allowVoiceNotes}
                  name="allowVoiceNotes"
                  type="checkbox"
                />
                Voice notes
              </label>
              <small>
                These apply when everyone can send. Mentors and group admins
                can always send.
              </small>
            </fieldset>
            {activeConversation.isAllStudents ? null : (
              <fieldset className={styles.settingsGroup}>
                <legend>New students</legend>
                <label className={styles.checkboxLabel}>
                  <input
                    defaultChecked={Boolean(settings.autoJoinNewStudents)}
                    name="autoJoinNewStudents"
                    type="checkbox"
                  />
                  Add newly approved students to this group automatically
                </label>
              </fieldset>
            )}
            {error ? <p className={styles.error}>{error}</p> : null}
            <button disabled={savingSettings} type="submit">
              {savingSettings ? (
                <Loader2 className={styles.spin} size={17} />
              ) : (
                <Settings size={17} />
              )}
              Save settings
            </button>
          </form>
        </div>
      ) : null}

      {ackFor ? (
        <div className={styles.modalOverlay}>
          <div className={styles.modal}>
            <header>
              <div>
                <span>Message info</span>
                <h2>Got it</h2>
              </div>
              <button
                aria-label="Close"
                onClick={() => setAckFor(null)}
                type="button"
              >
                <X size={18} />
              </button>
            </header>
            <div className={styles.memberList}>
              {ackFor.people === null ? (
                <Loader2 className={styles.spin} size={20} />
              ) : ackFor.people.length ? (
                ackFor.people.map((person) => (
                  <div key={person.userId}>
                    <span>{person.fullName}</span>
                    {person.at ? (
                      <time>
                        Confirmed{" "}
                        {new Intl.DateTimeFormat("en", {
                          day: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                          month: "short",
                        }).format(new Date(person.at))}
                      </time>
                    ) : (
                      <small className={styles.notYet}>Not yet</small>
                    )}
                  </div>
                ))
              ) : (
                <p>There are no students in this chat yet.</p>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {seenFor ? (
        <div className={styles.modalOverlay}>
          <div className={styles.modal}>
            <header>
              <div>
                <span>Message info</span>
                <h2>Seen by</h2>
              </div>
              <button
                aria-label="Close"
                onClick={() => setSeenFor(null)}
                type="button"
              >
                <X size={18} />
              </button>
            </header>
            <div className={styles.memberList}>
              {seenFor.people === null ? (
                <Loader2 className={styles.spin} size={20} />
              ) : seenFor.people.length ? (
                seenFor.people.map((person) => (
                  <div key={person.userId}>
                    <span>{person.fullName}</span>
                    <time>
                      {new Intl.DateTimeFormat("en", {
                        day: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                        month: "short",
                      }).format(new Date(person.seenAt))}
                    </time>
                  </div>
                ))
              ) : (
                <p>Nobody has opened this chat since you sent it.</p>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {infoOpen && activeConversation ? (
        <div className={styles.modalOverlay}>
          <div className={styles.modal}>
            <header>
              <div>
                <span>Group info</span>
                <h2>{conversationDisplayTitle(activeConversation)}</h2>
              </div>
              <button
                aria-label="Close"
                onClick={() => setInfoOpen(false)}
                type="button"
              >
                <X size={18} />
              </button>
            </header>
            <div className={styles.infoTabs} role="tablist">
              {(
                [
                  ["members", "Members"],
                  ["media", `Media${shared ? ` ${shared.media.length}` : ""}`],
                  ["docs", `Docs${shared ? ` ${shared.docs.length}` : ""}`],
                  ["links", `Links${shared ? ` ${shared.links.length}` : ""}`],
                  ["starred", `Starred${shared ? ` ${shared.starred.length}` : ""}`],
                ] as const
              ).map(([tab, label]) => (
                <button
                  aria-selected={infoTab === tab}
                  className={infoTab === tab ? styles.infoTabActive : undefined}
                  key={tab}
                  onClick={() => setInfoTab(tab)}
                  role="tab"
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
            {infoTab !== "members" ? (
              shared === null ? (
                <Loader2 className={styles.spin} size={20} />
              ) : infoTab === "media" ? (
                shared.media.length ? (
                  <div className={styles.mediaGrid}>
                    {shared.media.map((item) => (
                      <a
                        href={item.url ?? undefined}
                        key={item.id}
                        rel="noopener noreferrer"
                        target="_blank"
                        title={`${item.name} · ${item.sender} · ${formatSharedDate(item.createdAt)}`}
                      >
                        {item.url ? (
                          item.kind === "image" ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img alt={item.name} loading="lazy" src={item.url} />
                          ) : (
                            <video muted preload="metadata" src={item.url} />
                          )
                        ) : (
                          <ImageIcon size={18} />
                        )}
                        {item.kind === "video" ? <span>Video</span> : null}
                      </a>
                    ))}
                  </div>
                ) : (
                  <p className={styles.sharedEmpty}>
                    <ImageIcon size={16} /> No photos or videos yet.
                  </p>
                )
              ) : infoTab === "docs" ? (
                shared.docs.length ? (
                  <div className={styles.sharedList}>
                    {shared.docs.map((item) => (
                      <div key={item.id}>
                        {item.kind === "audio" ? (
                          <Mic size={14} />
                        ) : (
                          <FileText size={14} />
                        )}
                        <a
                          href={item.url ?? undefined}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          <strong>{item.name}</strong>
                          <small>
                            {item.size ? `${formatFileSize(item.size)} · ` : ""}
                            {item.sender} · {formatSharedDate(item.createdAt)}
                          </small>
                        </a>
                        <button
                          onClick={() => jumpToMessage(item.messageId)}
                          type="button"
                        >
                          Show
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className={styles.sharedEmpty}>
                    <FileText size={16} /> No documents or voice notes yet.
                  </p>
                )
              ) : infoTab === "starred" ? (
                shared.starred.length ? (
                  <div className={styles.sharedList}>
                    {shared.starred.map((item) => (
                      <div key={item.id}>
                        <Star size={14} />
                        <span className={styles.starredText}>
                          <strong>{item.body}</strong>
                          <small>
                            {item.sender} · {formatSharedDate(item.createdAt)}
                          </small>
                        </span>
                        <button
                          onClick={() => jumpToMessage(item.messageId)}
                          type="button"
                        >
                          Show
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className={styles.sharedEmpty}>
                    <Star size={16} /> Tap the star on a message to save it here.
                  </p>
                )
              ) : shared.links.length ? (
                <div className={styles.sharedList}>
                  {shared.links.map((item) => (
                    <div key={item.id}>
                      <Link2 size={14} />
                      <a
                        href={item.url}
                        rel="noopener noreferrer nofollow"
                        target="_blank"
                      >
                        <strong>{item.host}</strong>
                        <small>
                          {item.url.length > 60
                            ? `${item.url.slice(0, 60)}…`
                            : item.url}
                        </small>
                        <small>
                          {item.sender} · {formatSharedDate(item.createdAt)}
                        </small>
                      </a>
                      <button
                        onClick={() => jumpToMessage(item.messageId)}
                        type="button"
                      >
                        Show
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className={styles.sharedEmpty}>
                  <Link2 size={16} /> No links yet.
                </p>
              )
            ) : null}
            {infoTab === "members" ? (
            <>
            <ul className={styles.ruleList}>
              {groupRules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <h3 className={styles.memberHeading}>
              {members
                ? `${members.length} ${members.length === 1 ? "member" : "members"}`
                : "Members"}
            </h3>
            <div className={styles.memberList}>
              {members === null ? (
                <Loader2 className={styles.spin} size={20} />
              ) : (
                members.map((member) => (
                  <div key={member.userId}>
                    <span>
                      {member.fullName}
                      {member.isYou ? " (you)" : ""}
                    </span>
                    <span className={styles.memberBadges}>
                      {member.isMentor ? <small>Mentor</small> : null}
                      {!member.isMentor && member.isAdmin ? (
                        <small className={styles.adminBadge}>
                          <ShieldCheck size={9} /> Admin
                        </small>
                      ) : null}
                      {isMentorServer && !member.isMentor && isGroup ? (
                        <button
                          className={styles.adminToggle}
                          onClick={() =>
                            void setMemberAdmin(member, !member.isAdmin)
                          }
                          type="button"
                        >
                          {member.isAdmin ? "Remove admin" : "Make admin"}
                        </button>
                      ) : null}
                    </span>
                  </div>
                ))
              )}
            </div>
            </>
            ) : null}
            {error ? <p className={styles.error}>{error}</p> : null}
          </div>
        </div>
      ) : null}

      {pollOpen && activeConversation ? (
        <div className={styles.modalOverlay}>
          <form className={styles.modal} onSubmit={createPoll}>
            <header>
              <div>
                <span>New poll</span>
                <h2>{conversationDisplayTitle(activeConversation)}</h2>
              </div>
              <button
                aria-label="Close"
                onClick={() => setPollOpen(false)}
                type="button"
              >
                <X size={18} />
              </button>
            </header>
            <label>
              Question
              <input
                maxLength={300}
                name="question"
                placeholder="Which pair should we cover in tomorrow's live class?"
                required
              />
            </label>
            {pollOptions.map((option, index) => (
              <label key={index}>
                Option {index + 1}
                <span className={styles.pollOptionInput}>
                  <input
                    maxLength={100}
                    onChange={(event) =>
                      setPollOptions((current) =>
                        current.map((value, i) =>
                          i === index ? event.target.value : value,
                        ),
                      )
                    }
                    placeholder={index === 0 ? "EURUSD" : index === 1 ? "XAUUSD" : ""}
                    value={option}
                  />
                  {pollOptions.length > 2 ? (
                    <button
                      aria-label={`Remove option ${index + 1}`}
                      onClick={() =>
                        setPollOptions((current) =>
                          current.filter((_, i) => i !== index),
                        )
                      }
                      type="button"
                    >
                      <X size={12} />
                    </button>
                  ) : null}
                </span>
              </label>
            ))}
            {pollOptions.length < 10 ? (
              <button
                className={styles.addOption}
                onClick={() => setPollOptions((current) => [...current, ""])}
                type="button"
              >
                + Add option
              </button>
            ) : null}
            <label className={styles.checkboxLabel}>
              <input name="allowMultiple" type="checkbox" />
              Allow more than one answer
            </label>
            {error ? <p className={styles.error}>{error}</p> : null}
            <button disabled={creatingPoll} type="submit">
              {creatingPoll ? (
                <Loader2 className={styles.spin} size={17} />
              ) : (
                <BarChart3 size={17} />
              )}
              Send poll
            </button>
          </form>
        </div>
      ) : null}

      {lightbox !== null && lightboxImages[lightbox] ? (
        <div
          className={styles.lightbox}
          onClick={() => setLightbox(null)}
          role="dialog"
        >
          <header onClick={(event) => event.stopPropagation()}>
            <span>
              <strong>{lightboxImages[lightbox].sender}</strong>
              <small>
                {formatSharedDate(lightboxImages[lightbox].createdAt)} ·{" "}
                {lightbox + 1} of {lightboxImages.length}
              </small>
            </span>
            <a
              href={lightboxImages[lightbox].url}
              rel="noopener noreferrer"
              target="_blank"
            >
              Open original
            </a>
            <button
              aria-label="Close"
              onClick={() => setLightbox(null)}
              type="button"
            >
              <X size={20} />
            </button>
          </header>
          {lightbox > 0 ? (
            <button
              aria-label="Previous picture"
              className={styles.lightboxPrev}
              onClick={(event) => {
                event.stopPropagation();
                setLightbox(lightbox - 1);
              }}
              type="button"
            >
              <ChevronLeft size={26} />
            </button>
          ) : null}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            alt={lightboxImages[lightbox].name}
            onClick={(event) => event.stopPropagation()}
            src={lightboxImages[lightbox].url}
          />
          {lightbox < lightboxImages.length - 1 ? (
            <button
              aria-label="Next picture"
              className={styles.lightboxNext}
              onClick={(event) => {
                event.stopPropagation();
                setLightbox(lightbox + 1);
              }}
              type="button"
            >
              <ChevronRight size={26} />
            </button>
          ) : null}
        </div>
      ) : null}

      {signalModalOpen ? (
        <div className={styles.modalOverlay}>
          <form className={styles.modal} onSubmit={postSignal}>
            <header>
              <div>
                <span>Trade call</span>
                <h2>Post signal</h2>
              </div>
              <button
                aria-label="Close"
                onClick={() => setSignalModalOpen(false)}
                type="button"
              >
                <X size={18} />
              </button>
            </header>
            <label>
              Signal title
              <input
                maxLength={120}
                name="title"
                placeholder="EURUSD long setup"
                required
              />
            </label>
            <label>
              Signal body
              <textarea
                maxLength={5000}
                name="body"
                placeholder="Entry, stop loss, take profit, and notes..."
                required
                rows={5}
              />
            </label>
            {error ? <p className={styles.error}>{error}</p> : null}
            <button disabled={postingSignal} type="submit">
              {postingSignal ? (
                <Loader2 className={styles.spin} size={17} />
              ) : (
                <TrendingUp size={17} />
              )}
              Post signal
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
