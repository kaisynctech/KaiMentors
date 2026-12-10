"use client";

import { type ChangeEvent, type FormEvent, type KeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  EyeOff,
  Flag,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ImagePlus,
  Loader2,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Pin,
  Send,
  Settings,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { extractLinks, splitByLinks } from "@/lib/message-links";
import { videoEmbedUrl } from "@/lib/community-media";
import { personColour } from "@/lib/person-colour";
import { storageUploadErrorMessage, uploadDirectToStorage } from "@/lib/tus-direct-upload";
import {
  applyReaction,
  COMMUNITY_REACTIONS,
  COMMUNITY_TOPICS,
  mentionsStillInText,
  TOPIC_LABELS,
  type CommunityComment,
  type CommunityFeedData,
  type CommunityMedia,
  MAX_POST_IMAGE_BYTES,
  MAX_POST_MEDIA,
  MAX_POST_VIDEO_BYTES,
  type CommunityPost,
  type CommunityReport,
  type CommunitySettings,
  type CommunityTopic,
  type CommunityViewer,
  type ReactionSummary,
} from "@/lib/community-types";
import styles from "./community-feed.module.css";

type Person = { id: string; name: string; isMentor?: boolean };

interface CommunityFeedProps {
  traderId: string;
  photos: ReactNode;
  viewer: CommunityViewer;
  initial: CommunityFeedData;
  settings: CommunitySettings;
  moderation?: { reports: CommunityReport[]; muted: { userId: string; name: string }[] };
  focusPostId?: string | null;
}

/* ── Helpers ────────────────────────────────────────────────────────────── */

async function act<T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T & { error?: string }> {
  const res = await fetch("/api/community/posts/actions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!res) return { error: "You seem to be offline. Please try again." } as T & { error?: string };
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok && !json.error) json.error = "Something went wrong. Please try again.";
  return json;
}

function timeAgo(iso: string): string {
  const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

function RichText({ text }: { text: string }) {
  return (
    <>
      {splitByLinks(text).map((part, index) =>
        part.url ? (
          <a href={part.url} key={index} rel="noopener noreferrer" target="_blank">
            {part.text}
          </a>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

function Avatar({ name, seed, small }: { name: string; seed?: string | null; small?: boolean }) {
  return (
    <span
      className={`${styles.avatar} ${small ? styles.avatarSmall : ""}`}
      style={{ background: personColour(seed ?? name) }}
    >
      {initials(name)}
    </span>
  );
}

function ReactionTally({ summary }: { summary: ReactionSummary }) {
  if (summary.total === 0) return null;
  const top = Object.entries(summary.counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([emoji]) => emoji)
    .join("");
  return (
    <span className={styles.tally} title={Object.entries(summary.counts).map(([e, n]) => `${e} ${n}`).join("  ")}>
      <span className={styles.tallyEmoji}>{top}</span> {summary.total}
    </span>
  );
}

function ReactButton({
  summary,
  onReact,
  compact,
}: {
  summary: ReactionSummary;
  onReact: (emoji: string) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setOpen(true);
  };
  const hide = () => {
    closeTimer.current = setTimeout(() => setOpen(false), 250);
  };
  return (
    <span className={styles.reactWrap} onMouseEnter={show} onMouseLeave={hide}>
      {open ? (
        <span className={styles.reactPicker} role="menu">
          {COMMUNITY_REACTIONS.map((emoji) => (
            <button
              aria-label={`React ${emoji}`}
              className={summary.mine === emoji ? styles.reactPicked : ""}
              key={emoji}
              onClick={() => {
                setOpen(false);
                onReact(emoji);
              }}
              type="button"
            >
              {emoji}
            </button>
          ))}
        </span>
      ) : null}
      <button
        className={`${compact ? styles.linkBtn : styles.actionBtn} ${summary.mine ? styles.reacted : ""}`}
        onClick={() => onReact(summary.mine ?? "👍")}
        onContextMenu={(e) => {
          e.preventDefault();
          setOpen(true);
        }}
        type="button"
      >
        {summary.mine ? <span>{summary.mine}</span> : compact ? null : <span>👍</span>}
        {compact ? (summary.mine ? " Reacted" : "Like") : summary.mine ? "Reacted" : "Like"}
      </button>
    </span>
  );
}

/* ── Photos and videos in a post (swipe through, like Instagram) ─────── */

function MediaCarousel({ media, onOpen }: { media: CommunityMedia[]; onOpen: (index: number) => void }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);

  function go(next: number) {
    const track = trackRef.current;
    if (!track) return;
    const clamped = Math.max(0, Math.min(media.length - 1, next));
    track.scrollTo({ left: clamped * track.clientWidth, behavior: "smooth" });
  }

  function onScroll() {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0) return;
    setIndex(Math.round(track.scrollLeft / track.clientWidth));
  }

  return (
    <div className={styles.carousel}>
      <div className={styles.carouselTrack} onScroll={onScroll} ref={trackRef}>
        {media.map((item, i) => (
          <div className={styles.carouselSlide} key={item.url}>
            {item.kind === "video" ? (
              <video controls playsInline preload="metadata" src={item.url} />
            ) : (
              <button onClick={() => onOpen(i)} type="button">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img alt="" loading="lazy" src={item.url} />
              </button>
            )}
          </div>
        ))}
      </div>
      {media.length > 1 ? (
        <>
          <span className={styles.carouselCount}>
            {index + 1}/{media.length}
          </span>
          {index > 0 ? (
            <button aria-label="Previous" className={`${styles.carouselArrow} ${styles.carouselPrev}`} onClick={() => go(index - 1)} type="button">
              <ChevronLeft size={18} />
            </button>
          ) : null}
          {index < media.length - 1 ? (
            <button aria-label="Next" className={`${styles.carouselArrow} ${styles.carouselNext}`} onClick={() => go(index + 1)} type="button">
              <ChevronRight size={18} />
            </button>
          ) : null}
          <div className={styles.carouselDots}>
            {media.map((item, i) => (
              <span className={i === index ? styles.dotActive : ""} key={item.url} />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

// The first link in a post: YouTube and Vimeo play inside the post, other
// links show as a card.
function LinkPreview({ text }: { text: string }) {
  const link = extractLinks(text)[0];
  if (!link) return null;
  const embed = videoEmbedUrl(link.url);
  if (embed) {
    return (
      <div className={styles.embed}>
        <iframe
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          src={embed}
          title="Video"
        />
      </div>
    );
  }
  return (
    <a className={styles.linkCard} href={link.url} rel="noopener noreferrer" target="_blank">
      <span className={styles.linkIcon}>
        <ExternalLink size={16} />
      </span>
      <span className={styles.linkText}>
        <strong>{link.host}</strong>
        <small>{link.url}</small>
      </span>
    </a>
  );
}

/* ── Composer for comments, with @mentions ──────────────────────────────── */

function CommentComposer({
  traderId,
  placeholder,
  autoFocus,
  replyTo,
  onCancelReply,
  onSubmit,
}: {
  traderId: string;
  placeholder: string;
  autoFocus?: boolean;
  replyTo?: string | null;
  onCancelReply?: () => void;
  onSubmit: (body: string, mentions: string[]) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Person[]>([]);
  const [suggestions, setSuggestions] = useState<Person[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus, replyTo]);

  useEffect(() => {
    if (mentionQuery === null) {
      setSuggestions([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/community/posts/people?traderId=${traderId}&q=${encodeURIComponent(mentionQuery)}`, {
        signal: controller.signal,
      })
        .then((r) => r.json())
        .then((json: { people?: Person[] }) => setSuggestions(json.people ?? []))
        .catch(() => undefined);
    }, 180);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [mentionQuery, traderId]);

  function onChange(e: ChangeEvent<HTMLTextAreaElement>) {
    const value = e.target.value;
    setText(value);
    const caret = e.target.selectionStart ?? value.length;
    const match = /(^|\s)@([^\s@]{0,30})$/.exec(value.slice(0, caret));
    setMentionQuery(match ? match[2] : null);
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
  }

  function pick(person: Person) {
    const el = inputRef.current;
    const caret = el?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/@([^\s@]{0,30})$/, `@${person.name} `);
    setText(before + text.slice(caret));
    setPicked((prev) => (prev.some((p) => p.id === person.id) ? prev : [...prev, person]));
    setMentionQuery(null);
    requestAnimationFrame(() => el?.focus());
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await onSubmit(text.trim(), mentionsStillInText(text, picked));
    setBusy(false);
    if (ok) {
      setText("");
      setPicked([]);
      if (inputRef.current) inputRef.current.style.height = "auto";
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && suggestions.length === 0) {
      e.preventDefault();
      void submit();
    }
    if (e.key === "Escape" && onCancelReply) onCancelReply();
  }

  return (
    <form className={styles.commentComposer} onSubmit={submit}>
      {replyTo ? (
        <div className={styles.replyingTo}>
          Replying to <strong>{replyTo}</strong>
          <button aria-label="Cancel reply" onClick={onCancelReply} type="button">
            <X size={12} />
          </button>
        </div>
      ) : null}
      <div className={styles.commentInputRow}>
        <textarea
          maxLength={2000}
          onChange={onChange}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          ref={inputRef}
          rows={1}
          value={text}
        />
        <button aria-label="Send comment" className={styles.sendBtn} disabled={busy || !text.trim()} type="submit">
          {busy ? <Loader2 className={styles.spin} size={15} /> : <Send size={15} />}
        </button>
      </div>
      {suggestions.length > 0 ? (
        <ul className={styles.mentionList}>
          {suggestions.map((person) => (
            <li key={person.id}>
              <button onMouseDown={(e) => e.preventDefault()} onClick={() => pick(person)} type="button">
                <Avatar name={person.name} seed={person.id} small /> {person.name}
                {person.isMentor ? <span className={styles.badge}>Mentor</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </form>
  );
}

/* ── Post card ──────────────────────────────────────────────────────────── */

function PostCard({
  post,
  traderId,
  viewer,
  settings,
  focused,
  onReplace,
  onRemove,
  onToast,
  onMuted,
  onOpenImage,
}: {
  post: CommunityPost;
  traderId: string;
  viewer: CommunityViewer;
  settings: CommunitySettings;
  focused: boolean;
  onReplace: (post: CommunityPost) => void;
  onRemove: (postId: string) => void;
  onToast: (text: string) => void;
  onMuted: (userId: string, name: string) => void;
  onOpenImage: (media: CommunityMedia[], index: number) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editBody, setEditBody] = useState(post.body);
  const [editTopic, setEditTopic] = useState<CommunityTopic>(post.topic);
  const [showAll, setShowAll] = useState(focused);
  const [showComposer, setShowComposer] = useState(focused);
  const [replyTo, setReplyTo] = useState<CommunityComment | null>(null);
  const [busy, setBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
        setConfirmDelete(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menuOpen]);

  const isAuthor = post.authorId === viewer.userId;
  const canComment =
    post.status === "published" &&
    (viewer.isMentor || (!viewer.muted && !post.commentsLocked && settings.commentsEnabled));

  const topLevel = post.comments.filter((c) => !c.parentId);
  const repliesByParent = useMemo(() => {
    const map = new Map<string, CommunityComment[]>();
    for (const comment of post.comments) {
      if (!comment.parentId) continue;
      map.set(comment.parentId, [...(map.get(comment.parentId) ?? []), comment]);
    }
    return map;
  }, [post.comments]);
  const visibleTop = showAll ? topLevel : topLevel.slice(-2);
  const hiddenCount = post.comments.length - visibleTop.reduce((n, c) => n + 1 + (repliesByParent.get(c.id)?.length ?? 0), 0);

  async function react(targetType: "post" | "comment", targetId: string, emoji: string, current: ReactionSummary) {
    const next = current.mine === emoji ? null : emoji;
    const patch = (summary: ReactionSummary) => applyReaction(summary, next);
    onReplace(
      targetType === "post"
        ? { ...post, reactions: patch(post.reactions) }
        : { ...post, comments: post.comments.map((c) => (c.id === targetId ? { ...c, reactions: patch(c.reactions) } : c)) },
    );
    const json = await act<{ mine: string | null }>({ action: "react", traderId, targetType, targetId, emoji });
    if (json.error) {
      onToast(json.error);
      onReplace(post);
    }
  }

  async function moderate(moderation: string, done: string) {
    setMenuOpen(false);
    setBusy(true);
    const json = await act<{ post: CommunityPost | null }>({ action: "moderate", traderId, postId: post.id, moderation });
    setBusy(false);
    if (json.error) return onToast(json.error);
    if (json.post) onReplace(json.post);
    onToast(done);
  }

  async function remove() {
    setBusy(true);
    const json = await act({ action: "delete_post", traderId, postId: post.id });
    setBusy(false);
    setMenuOpen(false);
    if (json.error) return onToast(json.error);
    onRemove(post.id);
    onToast("Post deleted.");
  }

  async function saveEdit() {
    setBusy(true);
    const json = await act<{ post: CommunityPost | null }>({
      action: "edit_post",
      traderId,
      postId: post.id,
      topic: editTopic,
      body: editBody,
    });
    setBusy(false);
    if (json.error) return onToast(json.error);
    if (json.post) onReplace(json.post);
    setEditing(false);
  }

  async function report(commentId?: string) {
    setMenuOpen(false);
    const json = await act({ action: "report", traderId, postId: commentId ? null : post.id, commentId: commentId ?? null });
    onToast(json.error ?? "Thanks. The mentors have been told.");
  }

  async function mute(userId: string, name: string) {
    setMenuOpen(false);
    const json = await act({ action: "mute", traderId, userId, muted: true });
    if (json.error) return onToast(json.error);
    onMuted(userId, name);
    onToast(`${name} can no longer post or comment.`);
  }

  async function addComment(body: string, mentions: string[]) {
    const json = await act<{ post: CommunityPost | null }>({
      action: "comment",
      traderId,
      postId: post.id,
      parentId: replyTo?.id ?? null,
      body,
      mentions,
    });
    if (json.error) {
      onToast(json.error);
      return false;
    }
    if (json.post) onReplace(json.post);
    setReplyTo(null);
    setShowAll(true);
    return true;
  }

  async function deleteComment(commentId: string) {
    const json = await act<{ post: CommunityPost | null }>({ action: "delete_comment", traderId, commentId });
    if (json.error) return onToast(json.error);
    if (json.post) onReplace(json.post);
  }

  function renderComment(comment: CommunityComment, isReply: boolean) {
    const mine = comment.authorId === viewer.userId;
    return (
      <div className={`${styles.comment} ${isReply ? styles.reply : ""}`} key={comment.id}>
        <Avatar name={comment.authorName} seed={comment.authorId} small />
        <div className={styles.commentMain}>
          <div className={`${styles.commentBubble} ${comment.deleted ? styles.commentDeleted : ""}`}>
            <span className={styles.commentAuthor} style={{ color: personColour(comment.authorId ?? comment.authorName) }}>
              {comment.deleted ? "" : comment.authorName}
              {comment.authorIsMentor && !comment.deleted ? <span className={styles.badge}>Mentor</span> : null}
            </span>
            <p>{comment.deleted ? "This comment was removed." : <RichText text={comment.body} />}</p>
            {comment.reactions.total > 0 ? (
              <span className={styles.commentTally}>
                <ReactionTally summary={comment.reactions} />
              </span>
            ) : null}
          </div>
          {!comment.deleted ? (
            <div className={styles.commentActions}>
              <span>{timeAgo(comment.createdAt)}</span>
              {post.status === "published" ? (
                <ReactButton
                  compact
                  onReact={(emoji) => void react("comment", comment.id, emoji, comment.reactions)}
                  summary={comment.reactions}
                />
              ) : null}
              {canComment ? (
                <button
                  className={styles.linkBtn}
                  onClick={() => {
                    setReplyTo(comment);
                    setShowComposer(true);
                  }}
                  type="button"
                >
                  Reply
                </button>
              ) : null}
              {mine || viewer.isMentor ? (
                <button className={styles.linkBtn} onClick={() => void deleteComment(comment.id)} type="button">
                  Delete
                </button>
              ) : (
                <button className={styles.linkBtn} onClick={() => void report(comment.id)} type="button">
                  Report
                </button>
              )}
              {viewer.isMentor && comment.authorId && !comment.authorIsMentor ? (
                <button
                  className={styles.linkBtn}
                  onClick={() => void mute(comment.authorId!, comment.authorName)}
                  type="button"
                >
                  Mute
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <article
      className={`${styles.post} ${focused ? styles.postFocused : ""} ${post.status !== "published" ? styles.postMuted : ""}`}
      id={`post-${post.id}`}
    >
      <header className={styles.postHeader}>
        <Avatar name={post.authorName} seed={post.authorId} />
        <div className={styles.postWho}>
          <span className={styles.postAuthor}>
            {post.authorName}
            {post.authorIsMentor ? <span className={styles.badge}>Mentor</span> : null}
          </span>
          <span className={styles.postMeta}>
            <span className={`${styles.topicChip} ${styles[`topic_${post.topic}`] ?? ""}`}>{TOPIC_LABELS[post.topic]}</span>
            · {timeAgo(post.createdAt)}
            {post.edited ? " · edited" : ""}
          </span>
        </div>
        <div className={styles.postFlags}>
          {post.pinned ? (
            <span className={`${styles.flag} ${styles.flagPinned}`}>
              <Pin size={12} /> Pinned
            </span>
          ) : null}
          {post.status === "pending" ? <span className={`${styles.flag} ${styles.flagWarn}`}>Waiting for approval</span> : null}
          {post.status === "hidden" ? (
            <span className={`${styles.flag} ${styles.flagWarn}`}>
              <EyeOff size={12} /> Hidden
            </span>
          ) : null}
          {post.commentsLocked ? (
            <span className={styles.flag}>
              <Lock size={12} /> Comments off
            </span>
          ) : null}
        </div>
        <div className={styles.menuWrap} ref={menuRef}>
          <button aria-label="Post options" className={styles.iconBtn} disabled={busy} onClick={() => setMenuOpen((o) => !o)} type="button">
            {busy ? <Loader2 className={styles.spin} size={16} /> : <MoreHorizontal size={18} />}
          </button>
          {menuOpen ? (
            <div className={styles.menu} role="menu">
              {confirmDelete ? (
                <div className={styles.menuConfirm}>
                  <p>Delete this post and its comments? This can&apos;t be undone.</p>
                  <div>
                    <button onClick={() => setConfirmDelete(false)} type="button">
                      Cancel
                    </button>
                    <button className={styles.danger} onClick={() => void remove()} type="button">
                      Delete
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {viewer.isMentor && post.status === "pending" ? (
                    <button onClick={() => void moderate("approve", "Post approved. Students can see it now.")} type="button">
                      Approve post
                    </button>
                  ) : null}
                  {viewer.isMentor && post.status === "published" ? (
                    <button onClick={() => void moderate(post.pinned ? "unpin" : "pin", post.pinned ? "Unpinned." : "Pinned to the top.")} type="button">
                      <Pin size={14} /> {post.pinned ? "Unpin" : "Pin to top"}
                    </button>
                  ) : null}
                  {viewer.isMentor && post.status !== "pending" ? (
                    <button
                      onClick={() => void moderate(post.status === "hidden" ? "show" : "hide", post.status === "hidden" ? "Students can see this post again." : "Hidden from students.")}
                      type="button"
                    >
                      <EyeOff size={14} /> {post.status === "hidden" ? "Show to students" : "Hide from students"}
                    </button>
                  ) : null}
                  {viewer.isMentor ? (
                    <button onClick={() => void moderate(post.commentsLocked ? "unlock" : "lock", post.commentsLocked ? "Comments are on." : "Comments are off for this post.")} type="button">
                      <Lock size={14} /> {post.commentsLocked ? "Turn comments on" : "Turn comments off"}
                    </button>
                  ) : null}
                  {isAuthor ? (
                    <button
                      onClick={() => {
                        setMenuOpen(false);
                        setEditBody(post.body);
                        setEditTopic(post.topic);
                        setEditing(true);
                      }}
                      type="button"
                    >
                      Edit post
                    </button>
                  ) : null}
                  {viewer.isMentor && post.authorId && !post.authorIsMentor ? (
                    <button onClick={() => void mute(post.authorId!, post.authorName)} type="button">
                      <ShieldAlert size={14} /> Mute {post.authorName}
                    </button>
                  ) : null}
                  {!isAuthor ? (
                    <button onClick={() => void report()} type="button">
                      <Flag size={14} /> Report post
                    </button>
                  ) : null}
                  {isAuthor || viewer.isMentor ? (
                    <button className={styles.danger} onClick={() => setConfirmDelete(true)} type="button">
                      <Trash2 size={14} /> Delete post
                    </button>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </div>
      </header>

      {editing ? (
        <div className={styles.editBox}>
          <textarea maxLength={5000} onChange={(e) => setEditBody(e.target.value)} rows={4} value={editBody} />
          <div className={styles.editRow}>
            <select onChange={(e) => setEditTopic(e.target.value as CommunityTopic)} value={editTopic}>
              {COMMUNITY_TOPICS.filter((t) => t !== "announcements" || viewer.isMentor).map((t) => (
                <option key={t} value={t}>
                  {TOPIC_LABELS[t]}
                </option>
              ))}
            </select>
            <button className={styles.ghostBtn} onClick={() => setEditing(false)} type="button">
              Cancel
            </button>
            <button className={styles.primaryBtn} disabled={busy || (!editBody.trim() && post.media.length === 0)} onClick={() => void saveEdit()} type="button">
              Save
            </button>
          </div>
        </div>
      ) : (
        post.body ? (
          <p className={styles.postBody}>
            <RichText text={post.body} />
          </p>
        ) : null
      )}

      {post.media.length > 0 ? <MediaCarousel media={post.media} onOpen={(index) => onOpenImage(post.media, index)} /> : null}
      {!editing && post.media.length === 0 ? <LinkPreview text={post.body} /> : null}

      {post.status === "pending" && viewer.isMentor ? (
        <div className={styles.approveRow}>
          <button className={styles.primaryBtn} disabled={busy} onClick={() => void moderate("approve", "Post approved. Students can see it now.")} type="button">
            Approve
          </button>
          <button className={styles.ghostBtn} disabled={busy} onClick={() => { setMenuOpen(true); setConfirmDelete(true); }} type="button">
            Delete
          </button>
        </div>
      ) : null}

      {post.status === "published" ? (
        <>
          <div className={styles.counts}>
            <ReactionTally summary={post.reactions} />
            {post.comments.length > 0 ? (
              <button className={styles.linkBtn} onClick={() => setShowAll((v) => !v)} type="button">
                {post.comments.length} comment{post.comments.length === 1 ? "" : "s"}
              </button>
            ) : null}
          </div>
          <div className={styles.actions}>
            <ReactButton onReact={(emoji) => void react("post", post.id, emoji, post.reactions)} summary={post.reactions} />
            <button
              className={styles.actionBtn}
              disabled={!canComment}
              onClick={() => {
                setReplyTo(null);
                setShowComposer(true);
              }}
              title={canComment ? undefined : "Comments are off"}
              type="button"
            >
              <MessageCircle size={16} /> Comment
            </button>
          </div>
        </>
      ) : null}

      {post.comments.length > 0 || showComposer ? (
        <div className={styles.comments}>
          {hiddenCount > 0 && !showAll ? (
            <button className={styles.linkBtn} onClick={() => setShowAll(true)} type="button">
              View all {post.comments.length} comments
            </button>
          ) : null}
          {visibleTop.map((comment) => (
            <div key={comment.id}>
              {renderComment(comment, false)}
              {(repliesByParent.get(comment.id) ?? []).map((reply) => renderComment(reply, true))}
            </div>
          ))}
          {canComment && showComposer ? (
            <CommentComposer
              autoFocus
              onCancelReply={() => setReplyTo(null)}
              onSubmit={addComment}
              placeholder={replyTo ? `Reply to ${replyTo.authorName}…` : "Write a comment… (type @ to mention)"}
              replyTo={replyTo?.authorName ?? null}
              traderId={traderId}
            />
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

/* ── New post composer ──────────────────────────────────────────────────── */

type Draft = { file: File; preview: string; kind: "image" | "video" };

function PostComposer({
  traderId,
  viewer,
  settings,
  defaultTopic,
  onPosted,
  onToast,
}: {
  traderId: string;
  viewer: CommunityViewer;
  settings: CommunitySettings;
  defaultTopic: CommunityTopic | null;
  onPosted: (post: CommunityPost) => void;
  onToast: (text: string) => void;
}) {
  const [body, setBody] = useState("");
  const [topic, setTopic] = useState<CommunityTopic>("general");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [expanded, setExpanded] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const draftsRef = useRef<Draft[]>([]);
  draftsRef.current = drafts;

  // Posting from a topic tab starts in that topic.
  useEffect(() => {
    if (defaultTopic && (defaultTopic !== "announcements" || viewer.isMentor)) setTopic(defaultTopic);
  }, [defaultTopic, viewer.isMentor]);

  useEffect(() => () => draftsRef.current.forEach((d) => URL.revokeObjectURL(d.preview)), []);

  if (!viewer.isMentor && viewer.muted) {
    return <div className={styles.notice}>A mentor has paused your posting in this community. You can still read and react.</div>;
  }
  if (!viewer.isMentor && settings.postPolicy === "mentors_only") {
    return <div className={styles.notice}>Only mentors can post right now. You can react and comment on their posts.</div>;
  }

  function addFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    const room = MAX_POST_MEDIA - drafts.length;
    const accepted: Draft[] = [];
    let skipped = false;
    for (const file of files) {
      const kind = file.type.startsWith("video/") ? "video" : file.type.startsWith("image/") ? "image" : null;
      const max = kind === "video" ? MAX_POST_VIDEO_BYTES : MAX_POST_IMAGE_BYTES;
      if (!kind || file.size > max || accepted.length >= room) {
        skipped = true;
        continue;
      }
      accepted.push({ file, kind, preview: URL.createObjectURL(file) });
    }
    if (skipped) onToast("Up to 10 photos or videos per post. Photos up to 20 MB, videos up to 500 MB.");
    setDrafts((prev) => [...prev, ...accepted]);
    setExpanded(true);
  }

  function removeDraft(index: number) {
    setDrafts((prev) => {
      URL.revokeObjectURL(prev[index].preview);
      return prev.filter((_, i) => i !== index);
    });
  }

  async function upload(draft: Draft, position: number, total: number): Promise<string> {
    const start = await act<{ bucket: string; path: string; uploadUrl: string }>({
      action: "upload",
      traderId,
      fileName: draft.file.name,
      contentType: draft.file.type,
      sizeBytes: draft.file.size,
    });
    if (start.error || !start.path) throw new Error(start.error ?? "Upload failed");
    await uploadDirectToStorage({
      file: draft.file,
      uploadUrl: start.uploadUrl,
      bucketName: start.bucket,
      objectName: start.path,
      onProgress: (percent) => {
        setStatus(`Uploading ${draft.kind === "video" ? "video" : "photo"} ${position} of ${total} · ${percent}%`);
      },
    });
    return start.path;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if ((!body.trim() && drafts.length === 0) || busy) return;
    setBusy(true);
    try {
      const mediaPaths: string[] = [];
      for (const [index, draft] of drafts.entries()) {
        mediaPaths.push(await upload(draft, index + 1, drafts.length));
      }
      setStatus("Posting…");
      const json = await act<{ post: CommunityPost | null }>({ action: "post", traderId, topic, body, mediaPaths });
      if (json.error || !json.post) throw new Error(json.error ?? "Could not publish your post.");
      onPosted(json.post);
      drafts.forEach((d) => URL.revokeObjectURL(d.preview));
      setBody("");
      setDrafts([]);
      setExpanded(false);
      if (json.post.status === "pending") onToast("Sent. Your post will show once a mentor approves it.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      onToast(message && !/tus|status|response/i.test(message) ? message : storageUploadErrorMessage(err));
    } finally {
      setBusy(false);
      setStatus("");
    }
  }

  return (
    <form className={styles.composer} onSubmit={submit}>
      <div className={styles.composerTop}>
        <Avatar name={viewer.isMentor ? "Mentor" : "Me"} seed={viewer.userId} />
        <textarea
          maxLength={5000}
          onChange={(e) => setBody(e.target.value)}
          onFocus={() => setExpanded(true)}
          placeholder={viewer.isMentor ? "Share an update, a lesson or a trade with your students…" : "Share a trade, a win or a question with the academy…"}
          rows={expanded ? 4 : 2}
          value={body}
        />
      </div>
      {drafts.length > 0 ? (
        <div className={styles.draftMedia}>
          {drafts.map((draft, index) => (
            <span key={draft.preview}>
              {draft.kind === "video" ? (
                <video muted playsInline preload="metadata" src={draft.preview} />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img alt="" src={draft.preview} />
              )}
              {draft.kind === "video" ? <em className={styles.videoTag}>Video</em> : null}
              <button aria-label="Remove" disabled={busy} onClick={() => removeDraft(index)} type="button">
                <X size={12} />
              </button>
            </span>
          ))}
          {drafts.length < MAX_POST_MEDIA ? (
            <button className={styles.addMore} disabled={busy} onClick={() => fileRef.current?.click()} type="button">
              <ImagePlus size={18} />
            </button>
          ) : null}
        </div>
      ) : null}
      <div className={styles.composerBar}>
        <button className={styles.ghostBtn} disabled={drafts.length >= MAX_POST_MEDIA || busy} onClick={() => fileRef.current?.click()} type="button">
          <ImagePlus size={15} /> Photo / video
        </button>
        <input accept="image/*,video/mp4,video/webm,video/quicktime" hidden multiple onChange={addFiles} ref={fileRef} type="file" />
        <select aria-label="Topic" onChange={(e) => setTopic(e.target.value as CommunityTopic)} value={topic}>
          {COMMUNITY_TOPICS.filter((t) => t !== "announcements" || viewer.isMentor).map((t) => (
            <option key={t} value={t}>
              {TOPIC_LABELS[t]}
            </option>
          ))}
        </select>
        <span className={styles.composerHint}>
          {status || (!viewer.isMentor && settings.postPolicy === "approval" ? "A mentor approves posts before they show." : "")}
        </span>
        <button className={styles.primaryBtn} disabled={busy || (!body.trim() && drafts.length === 0)} type="submit">
          {busy ? <Loader2 className={styles.spin} size={14} /> : null} Post
        </button>
      </div>
    </form>
  );
}

/* ── Mentor panel ───────────────────────────────────────────────────────── */

function SettingsModal({
  onClose,
  traderId,
  settings,
  onSettings,
  reports,
  onReports,
  muted,
  onMuted,
  onToast,
  onJump,
}: {
  traderId: string;
  settings: CommunitySettings;
  onSettings: (s: CommunitySettings) => void;
  reports: CommunityReport[];
  onReports: (r: CommunityReport[]) => void;
  muted: { userId: string; name: string }[];
  onMuted: (m: { userId: string; name: string }[]) => void;
  onToast: (text: string) => void;
  onJump: (postId: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(settings);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    const json = await act({ action: "settings", traderId, ...draft });
    setBusy(false);
    if (json.error) return onToast(json.error);
    onSettings(draft);
    onToast("Community settings saved.");
  }

  async function resolve(id: string) {
    const json = await act({ action: "resolve_report", traderId, reportId: id });
    if (json.error) return onToast(json.error);
    onReports(reports.filter((r) => r.id !== id));
  }

  async function unmute(userId: string) {
    const json = await act({ action: "mute", traderId, userId, muted: false });
    if (json.error) return onToast(json.error);
    onMuted(muted.filter((m) => m.userId !== userId));
  }

  return (
    <div className={styles.modalBackdrop} onClick={onClose} role="presentation">
      <section aria-label="Community settings" className={styles.modal} onClick={(e) => e.stopPropagation()} role="dialog">
        <header className={styles.modalHeader}>
          <Settings size={16} /> Community settings
          <button aria-label="Close" className={styles.iconBtn} onClick={onClose} type="button">
            <X size={18} />
          </button>
        </header>
        <div className={styles.panelBody}>
          <fieldset>
            <legend>Who can post</legend>
            {(
              [
                ["everyone", "Everyone", "Students' posts show straight away."],
                ["approval", "Everyone, with approval", "Students' posts wait for a mentor to approve them."],
                ["mentors_only", "Mentors only", "Students can react and comment, but not post."],
              ] as const
            ).map(([value, label, hint]) => (
              <label className={styles.radio} key={value}>
                <input checked={draft.postPolicy === value} name="postPolicy" onChange={() => setDraft({ ...draft, postPolicy: value })} type="radio" />
                <span>
                  <strong>{label}</strong>
                  <small>{hint}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <label className={styles.checkbox}>
            <input checked={draft.commentsEnabled} onChange={(e) => setDraft({ ...draft, commentsEnabled: e.target.checked })} type="checkbox" />
            Students can comment
          </label>
          <div>
            <button className={styles.primaryBtn} disabled={busy} onClick={() => void save()} type="button">
              {busy ? <Loader2 className={styles.spin} size={14} /> : null} Save settings
            </button>
          </div>

          <h4>Reports</h4>
          {reports.length === 0 ? <p className={styles.muted}>No open reports.</p> : null}
          {reports.map((report) => (
            <div className={styles.reportRow} key={report.id}>
              <div>
                <strong>{report.commentId ? "Comment" : "Post"} by {report.authorName}</strong>
                <p>&ldquo;{report.excerpt || "(removed)"}&rdquo;</p>
                <small>Reported by {report.reporterName} · {timeAgo(report.createdAt)}</small>
              </div>
              <div className={styles.reportActions}>
                {report.postId ? (
                  <button className={styles.ghostBtn} onClick={() => { onClose(); onJump(report.postId!); }} type="button">
                    View
                  </button>
                ) : null}
                <button className={styles.ghostBtn} onClick={() => void resolve(report.id)} type="button">
                  Dismiss
                </button>
              </div>
            </div>
          ))}

          <h4>Muted members</h4>
          {muted.length === 0 ? <p className={styles.muted}>Nobody is muted.</p> : null}
          {muted.map((m) => (
            <div className={styles.reportRow} key={m.userId}>
              <span>{m.name}</span>
              <button className={styles.ghostBtn} onClick={() => void unmute(m.userId)} type="button">
                Unmute
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/* ── Feed ───────────────────────────────────────────────────────────────── */

export function CommunityFeed({ traderId, photos, viewer, initial, settings: initialSettings, moderation, focusPostId }: CommunityFeedProps) {
  const [settings, setSettings] = useState(initialSettings);
  const [pinned, setPinned] = useState(initial.pinned);
  const [posts, setPosts] = useState(initial.posts);
  const [pending, setPending] = useState(initial.pending);
  const [nextCursor, setNextCursor] = useState(initial.nextCursor);
  const [topic, setTopic] = useState<CommunityTopic | null>(null);
  const [view, setView] = useState<"feed" | "photos">("feed");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState("");
  const [reports, setReports] = useState(moderation?.reports ?? []);
  const [muted, setMuted] = useState(moderation?.muted ?? []);
  const [focused, setFocused] = useState<string | null>(focusPostId ?? null);
  const [extra, setExtra] = useState<CommunityPost | null>(null);
  const [lightbox, setLightbox] = useState<{ media: CommunityMedia[]; index: number } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3500);
  }, []);

  const replace = useCallback((post: CommunityPost) => {
    const swap = (list: CommunityPost[]) => list.map((p) => (p.id === post.id ? post : p));
    // A post moves between lists when it's approved, pinned or unpinned.
    setPending((list) => (post.status === "pending" ? swap(list) : list.filter((p) => p.id !== post.id)));
    setPinned((list) => {
      const without = list.filter((p) => p.id !== post.id);
      return post.pinned && post.status === "published" ? [post, ...without] : without;
    });
    setPosts((list) => {
      const exists = list.some((p) => p.id === post.id);
      if (post.pinned && post.status === "published") return list.filter((p) => p.id !== post.id);
      if (post.status === "pending" && viewer.isMentor) return list.filter((p) => p.id !== post.id);
      if (exists) return swap(list);
      return [post, ...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    });
    setExtra((current) => (current?.id === post.id ? post : current));
  }, [viewer.isMentor]);

  const remove = useCallback((postId: string) => {
    const drop = (list: CommunityPost[]) => list.filter((p) => p.id !== postId);
    setPosts(drop);
    setPinned(drop);
    setPending(drop);
    setExtra((current) => (current?.id === postId ? null : current));
  }, []);

  async function load(nextTopic: CommunityTopic | null, before: string | null) {
    setLoading(true);
    const params = new URLSearchParams({ traderId });
    if (nextTopic) params.set("topic", nextTopic);
    if (before) params.set("before", before);
    const res = await fetch(`/api/community/posts?${params}`).catch(() => null);
    setLoading(false);
    if (!res?.ok) return showToast("Couldn't load posts. Please try again.");
    const page = (await res.json()) as CommunityFeedData;
    if (before) {
      setPosts((list) => [...list, ...page.posts.filter((p) => !list.some((q) => q.id === p.id))]);
    } else {
      setPinned(page.pinned);
      setPosts(page.posts);
      setPending(page.pending);
    }
    setNextCursor(page.nextCursor);
  }

  // Open a post from a notification link.
  const jumpTo = useCallback(
    async (postId: string) => {
      setFocused(postId);
      setView("feed");
      const el = document.getElementById(`post-${postId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      const res = await fetch(`/api/community/posts?traderId=${traderId}&postId=${postId}`).catch(() => null);
      if (!res?.ok) return showToast("That post is no longer available.");
      const { post } = (await res.json()) as { post: CommunityPost };
      setExtra(post);
      requestAnimationFrame(() => document.getElementById(`post-${postId}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
    },
    [showToast, traderId],
  );

  useEffect(() => {
    if (focusPostId) void jumpTo(focusPostId);
  }, [focusPostId, jumpTo]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setLightbox(null);
      if (e.key === "ArrowRight") setLightbox((l) => (l ? { ...l, index: (l.index + 1) % l.media.length } : l));
      if (e.key === "ArrowLeft") setLightbox((l) => (l ? { ...l, index: (l.index - 1 + l.media.length) % l.media.length } : l));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox]);

  const listed = new Set([...pinned, ...posts, ...pending].map((p) => p.id));
  const cardProps = {
    traderId,
    viewer,
    settings,
    onReplace: replace,
    onRemove: remove,
    onToast: showToast,
    onMuted: (userId: string, name: string) => setMuted((m) => (m.some((x) => x.userId === userId) ? m : [...m, { userId, name }])),
    onOpenImage: (media: CommunityMedia[], index: number) => setLightbox({ media, index }),
  };

  return (
    <div className={styles.feed}>
      <nav className={styles.topBar}>
        <div className={styles.topTabs} role="tablist">
          <button
            aria-selected={view === "feed" && !topic}
            className={view === "feed" && !topic ? styles.topTabActive : ""}
            onClick={() => { setView("feed"); setTopic(null); void load(null, null); }}
            role="tab"
            type="button"
          >
            All
          </button>
          {COMMUNITY_TOPICS.map((t) => (
            <button
              aria-selected={view === "feed" && topic === t}
              className={view === "feed" && topic === t ? styles.topTabActive : ""}
              key={t}
              onClick={() => { setView("feed"); setTopic(t); void load(t, null); }}
              role="tab"
              type="button"
            >
              {TOPIC_LABELS[t]}
            </button>
          ))}
          <button
            aria-selected={view === "photos"}
            className={view === "photos" ? styles.topTabActive : ""}
            onClick={() => setView("photos")}
            role="tab"
            type="button"
          >
            Photos
          </button>
        </div>
        {viewer.isMentor ? (
          <button className={styles.settingsBtn} onClick={() => setSettingsOpen(true)} type="button">
            <Settings size={15} /> Settings
            {reports.length + pending.length > 0 ? <span className={styles.countPill}>{reports.length + pending.length}</span> : null}
          </button>
        ) : null}
      </nav>

      {settingsOpen && viewer.isMentor ? (
        <SettingsModal
          muted={muted}
          onClose={() => setSettingsOpen(false)}
          onJump={(id) => void jumpTo(id)}
          onMuted={setMuted}
          onReports={setReports}
          onSettings={setSettings}
          onToast={showToast}
          reports={reports}
          settings={settings}
          traderId={traderId}
        />
      ) : null}

      {view === "photos" ? <div className={styles.photos}>{photos}</div> : null}

      {view === "feed" ? (
      <>
      <PostComposer
        defaultTopic={topic}
        onPosted={(post) => (post.status === "pending" && viewer.isMentor ? setPending((l) => [post, ...l]) : setPosts((l) => [post, ...l]))}
        onToast={showToast}
        settings={settings}
        traderId={traderId}
        viewer={viewer}
      />

      {extra && !listed.has(extra.id) ? <PostCard focused key={`extra-${extra.id}`} post={extra} {...cardProps} /> : null}

      {viewer.isMentor && pending.length > 0 ? (
        <section className={styles.pendingSection}>
          <h3>Waiting for your approval ({pending.length})</h3>
          {pending.map((post) => (
            <PostCard focused={focused === post.id} key={post.id} post={post} {...cardProps} />
          ))}
        </section>
      ) : null}

      {pinned.map((post) => (
        <PostCard focused={focused === post.id} key={post.id} post={post} {...cardProps} />
      ))}
      {posts.map((post) => (
        <PostCard focused={focused === post.id} key={post.id} post={post} {...cardProps} />
      ))}

      {pinned.length + posts.length === 0 && !loading ? (
        <div className={styles.empty}>
          <MessageCircle size={28} />
          <p>{topic ? `No posts in ${TOPIC_LABELS[topic]} yet.` : "No posts yet. Start the conversation!"}</p>
        </div>
      ) : null}

      {loading ? (
        <p className={styles.loading}>
          <Loader2 className={styles.spin} size={16} /> Loading…
        </p>
      ) : nextCursor ? (
        <button className={styles.loadMore} onClick={() => void load(topic, nextCursor)} type="button">
          Load more posts
        </button>
      ) : null}

      </>
      ) : null}

      {toast ? <div className={styles.toast} role="status">{toast}</div> : null}

      {lightbox ? (
        <div className={styles.lightbox} onClick={() => setLightbox(null)} role="dialog">
          <button aria-label="Close" className={styles.lightboxClose} type="button">
            <X size={22} />
          </button>
          {lightbox.media[lightbox.index]?.kind === "video" ? (
            <video autoPlay controls onClick={(e) => e.stopPropagation()} playsInline src={lightbox.media[lightbox.index].url} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img alt="" onClick={(e) => e.stopPropagation()} src={lightbox.media[lightbox.index]?.url} />
          )}
          {lightbox.media.length > 1 ? (
            <>
              <button
                aria-label="Previous"
                className={`${styles.carouselArrow} ${styles.lightboxPrev}`}
                onClick={(e) => { e.stopPropagation(); setLightbox((l) => (l ? { ...l, index: (l.index - 1 + l.media.length) % l.media.length } : l)); }}
                type="button"
              >
                <ChevronLeft size={20} />
              </button>
              <button
                aria-label="Next"
                className={`${styles.carouselArrow} ${styles.lightboxNext}`}
                onClick={(e) => { e.stopPropagation(); setLightbox((l) => (l ? { ...l, index: (l.index + 1) % l.media.length } : l)); }}
                type="button"
              >
                <ChevronRight size={20} />
              </button>
              <span className={styles.lightboxCount}>{lightbox.index + 1} of {lightbox.media.length}</span>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
