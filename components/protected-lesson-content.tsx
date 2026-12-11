"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, PartyPopper } from "lucide-react";
import Image from "next/image";
import { CourseVideo } from "@/components/course-video";
import { COURSE_MEDIA_SESSION_REFRESH_BEFORE_SECONDS } from "@/lib/media-limits";
import { safeExternalUrl, sanitizeLessonHtml } from "@/lib/safe-html";
import styles from "./protected-lesson-content.module.css";

type Media = { id: string; media_type: string; title: string; processing_state?: string };
type IssuedMedia = { url: string; playback: "chunks" | "file" };
type Block = {
  id: string;
  block_type: string;
  sort_order: number;
  media_id: string | null;
  content: Record<string, unknown>;
  media: Media | null;
  galleryMedia?: Array<{ sort_order: number; caption: string | null; media: Media | null }>;
};

export function ProtectedLessonContent({
  lessonId,
  blocks,
  resumeSeconds,
  completed,
  watermark,
  previewMode = false,
  courseWillBeComplete = false,
  courseId,
  courseHref,
}: {
  lessonId: string;
  blocks: Block[];
  resumeSeconds: number;
  completed: boolean;
  watermark: string;
  previewMode?: boolean;
  courseWillBeComplete?: boolean;
  courseId?: string;
  courseHref?: string;
}) {
  const [urls, setUrls] = useState<Record<string, IssuedMedia>>({});
  const [loading, setLoading] = useState(true);
  const [done, setDone] = useState(completed);
  const [courseComplete, setCourseComplete] = useState(false);
  const [certificateToken, setCertificateToken] = useState<string | null>(null);
  const lastWrite = useRef(0);
  const autoCompleted = useRef<Set<string>>(new Set());
  const expiresAt = useRef<Record<string, number>>({});
  const livePosition = useRef<Record<string, number>>({});
  const restoreAt = useRef<Record<string, number>>({});
  const errorTries = useRef<Record<string, number>>({});
  const refreshing = useRef<Set<string>>(new Set());

  const issueSession = useCallback(async (mediaId: string) => {
    const response = await fetch(`/api/course-media/${mediaId}/session`, { method: "POST" });
    if (!response.ok) return null;
    const payload = await response.json() as {
      url?: string;
      expiresIn?: number;
      mimeType?: string;
      playback?: "chunks" | "file";
    };
    if (!payload.url) return null;
    expiresAt.current[mediaId] = Date.now() + (payload.expiresIn ?? 7200) * 1000;
    return {
      url: payload.url,
      playback: payload.playback === "chunks" ? "chunks" as const : "file" as const,
    };
  }, []);

  const refreshMedia = useCallback(async (mediaId: string) => {
    if (refreshing.current.has(mediaId)) return;
    refreshing.current.add(mediaId);
    try {
      restoreAt.current[mediaId] = livePosition.current[mediaId] ?? restoreAt.current[mediaId];
      const next = await issueSession(mediaId);
      if (next) setUrls((prev) => ({ ...prev, [mediaId]: next }));
    } finally {
      refreshing.current.delete(mediaId);
    }
  }, [issueSession]);

  useEffect(() => {
    let active = true;
    const mediaIds = [...new Set(blocks.flatMap((block) => [block.media_id, ...(block.galleryMedia ?? []).map((item) => item.media?.id ?? null)]).filter((id): id is string => Boolean(id)))];
    Promise.all(mediaIds.map(async (mediaId) => {
      const url = await issueSession(mediaId);
      return url ? ([mediaId, url] as const) : null;
    })).then((entries) => {
      if (active) {
        setUrls(Object.fromEntries(entries.filter(Boolean) as Array<readonly [string, IssuedMedia]>));
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [blocks, issueSession]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      const lead = COURSE_MEDIA_SESSION_REFRESH_BEFORE_SECONDS * 1000;
      for (const mediaId of Object.keys(expiresAt.current)) {
        if (expiresAt.current[mediaId] - now <= lead) void refreshMedia(mediaId);
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [refreshMedia]);

  async function progress(position: number, isCompleted = false) {
    if (previewMode) return;
    const now = Date.now();
    if (!isCompleted && now - lastWrite.current < 15000) return;
    lastWrite.current = now;
    const response = await fetch("/api/course-progress", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lessonId, positionSeconds: Math.max(0, Math.floor(position)), completed: isCompleted }) });
    if (isCompleted) {
      setDone(true);
      if (courseWillBeComplete) setCourseComplete(true);
      // MB-123: certificateToken is the authoritative "course is complete"
      // signal from the server -- courseWillBeComplete above is only a
      // client-side optimistic pre-check computed before this request (and
      // doesn't account for the zero-required-lessons edge case), so also
      // trust whatever the API actually reports.
      const payload = await response.json().catch(() => null);
      if (payload?.certificateToken) {
        setCertificateToken(payload.certificateToken);
        setCourseComplete(true);
      }
    }
  }

  if (loading) return <div className={styles.loading}><Loader2 /> Preparing protected lesson...</div>;

  return <div className={styles.content}>
    {blocks.map((block) => {
      const value = block.content ?? {};
      if (block.block_type === "rich_text") return (
        <section
          className={styles.text}
          key={block.id}
          // Only plain formatting tags survive sanitizeLessonHtml: no scripts,
          // attributes or links, so lesson text can't act on a student's session.
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{ __html: sanitizeLessonHtml(value.html) }}
        />
      );
      if (block.block_type === "link") {
        const href = safeExternalUrl(value.url);
        const label = String(value.label || "Open supporting link");
        return href
          ? <a className={styles.link} href={href} key={block.id} rel="noopener noreferrer" target="_blank">{label}<ExternalLink /></a>
          : <div className={styles.unavailable} key={block.id}>{label} (link unavailable)</div>;
      }
      if (block.block_type === "gallery") {
        const items = (block.galleryMedia ?? []).filter((item) => item.media && urls[item.media.id]).sort((a, b) => a.sort_order - b.sort_order);
        return items.length ? <section className={styles.gallery} key={block.id}>{items.map((item) => <figure key={item.media!.id}><div className={styles.galleryImage}><div className={styles.watermark}>{watermark}</div><Image alt={item.caption ?? item.media!.title} fill sizes="(max-width: 600px) 100vw, 50vw" src={urls[item.media!.id].url} unoptimized /></div>{item.caption ? <figcaption>{item.caption}</figcaption> : null}</figure>)}</section> : <div className={styles.unavailable} key={block.id}>This protected gallery is unavailable or still processing.</div>;
      }
      const issued = block.media_id ? urls[block.media_id] : null;
      if (!issued) return <div className={styles.unavailable} key={block.id}>This protected media is unavailable or still processing.</div>;
      return <section className={styles.media} key={block.id}><div className={styles.watermark}>{watermark}</div>{block.block_type === "video" ? <CourseVideo controls controlsList="nodownload noremoteplayback" disablePictureInPicture fallbackUrl={issued.url} mediaId={block.media_id!} onEnded={(event) => progress(event.currentTarget.duration, true)} onLoadedMetadata={(event) => {
                const mediaId = block.media_id!;
                delete restoreAt.current[mediaId];
              }} onPause={(event) => progress(event.currentTarget.currentTime)} onPlaying={() => { if (block.media_id) errorTries.current[block.media_id] = 0; }} onError={() => {
                const mediaId = block.media_id;
                if (!mediaId) return;
                const tries = (errorTries.current[mediaId] ?? 0) + 1;
                errorTries.current[mediaId] = tries;
                if (tries > 3) return;
                void refreshMedia(mediaId);
              }} onTimeUpdate={(event) => {
                const video = event.currentTarget;
                if (block.media_id) livePosition.current[block.media_id] = video.currentTime;
                if (
                  !done &&
                  !autoCompleted.current.has(block.id) &&
                  video.duration > 0 &&
                  video.currentTime / video.duration >= 0.9
                ) {
                  autoCompleted.current.add(block.id);
                  progress(video.currentTime, true);
                  return;
                }
                progress(video.currentTime);
              }} restoreSeconds={restoreAt.current[block.media_id!] ?? null} resumeSeconds={resumeSeconds} useChunks={issued.playback === "chunks"} /> : block.block_type === "pdf" ? <iframe src={`${issued.url}#toolbar=0&navpanes=0`} title={block.media?.title ?? "Protected document"} /> : <Image alt={String(value.caption ?? block.media?.title ?? "")} height={900} src={issued.url} unoptimized width={1600} />}<p>{String(value.caption ?? block.media?.title ?? "")}</p></section>;
    })}
    <button className={styles.complete} disabled={done} onClick={() => progress(resumeSeconds, true)}>{done ? <><CheckCircle2 /> Lesson completed</> : "Mark lesson complete"}</button>
    {courseComplete && courseId && (
      <div className={styles.courseCompleteOverlay}>
        <PartyPopper size={28} className={styles.courseCompleteIcon} />
        <h2>{certificateToken ? "🎉 Course complete! You've earned your certificate." : "Course complete!"}</h2>
        <p>You&apos;ve finished all required lessons. Well done.</p>
        {certificateToken ? (
          <a className={styles.courseCompleteLink} href={`/certificates/${certificateToken}`}>
            View certificate
          </a>
        ) : null}
        <a className={styles.courseCompleteLink} href={courseHref ?? `/student/courses/${courseId}`}>
          View your progress
        </a>
      </div>
    )}
  </div>;
}
