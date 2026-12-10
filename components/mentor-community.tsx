"use client";

import Image from "next/image";
import { type FormEvent, useRef, useState } from "react";
import { Heart, ImageIcon, Loader2, Plus, Sparkles, Trash2, TrendingUp, UploadCloud } from "lucide-react";
import { videoEmbedUrl } from "@/lib/community-media";
import {
  fileTooLargeMessage,
  formatEta,
  maxBytesForAcademyUpload,
  resolveUploadContentType,
} from "@/lib/media-limits";
import { storageUploadErrorMessage, uploadDirectToStorage } from "@/lib/tus-direct-upload";
import styles from "./mentor-community.module.css";

/* ── Types ──────────────────────────────────────────────────────────────── */

interface Album {
  id: string;
  title: string;
  description: string | null;
  coverUrl: string | null;
  itemCount: number;
}

interface GalleryItem {
  id: string;
  type: "photo" | "video_upload" | "video_link";
  mediaUrl: string | null;
  videoUrl: string | null;
  caption: string | null;
  likeCount: number;
}

interface TradePost {
  id: string;
  body: string;
  imageUrl: string | null;
  createdAt: string;
  likeCount: number;
}

type PendingDelete =
  | { kind: "album"; id: string; label: string }
  | { kind: "item"; id: string; albumId: string; label: string }
  | { kind: "post"; id: string; label: string };

async function sendDelete(url: string, id: string): Promise<string | null> {
  const res = await fetch(url, {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id }),
  }).catch(() => null);
  if (res?.ok) return null;
  const json = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
  return json?.error ?? "Could not delete. Please try again.";
}

interface MentorCommunityProps {
  albums: Album[];
  tradePosts: TradePost[];
  itemsByAlbum: Record<string, GalleryItem[]>;
}

/* ── Upload helper ──────────────────────────────────────────────────────── */

async function uploadFile(
  file: File,
  category: "gallery" | "trades",
  onProgress?: (percent: number, eta: string | null) => void,
): Promise<string> {
  const contentType = resolveUploadContentType(file);
  const max = maxBytesForAcademyUpload(contentType);
  if (file.size > max) throw new Error(fileTooLargeMessage(file, max));
  const startedAt = Date.now();
  const res = await fetch("/api/community/upload", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fileName: file.name,
      contentType,
      sizeBytes: file.size,
      category,
    }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({})) as { error?: string };
    throw new Error(json.error ?? "Upload URL failed");
  }
  const { uploadUrl, bucketName, storagePath } = (await res.json()) as {
    uploadUrl: string;
    bucketName: string;
    storagePath: string;
  };
  await uploadDirectToStorage({
    file,
    uploadUrl,
    bucketName,
    objectName: storagePath,
    onProgress: (percent, sent, total) => {
      onProgress?.(percent, formatEta(sent, total, startedAt));
    },
  });
  return storagePath;
}

/* ── Component ──────────────────────────────────────────────────────────── */

export function MentorCommunity({
  albums: initialAlbums,
  tradePosts: initialPosts,
  itemsByAlbum: initialItems,
}: MentorCommunityProps) {
  const [tab, setTab] = useState<"gallery" | "trades">("gallery");
  const [albums, setAlbums] = useState(initialAlbums);
  const [itemsByAlbum, setItemsByAlbum] = useState(initialItems);
  const [posts, setPosts] = useState(initialPosts);
  const [activeAlbum, setActiveAlbum] = useState<string | null>(null);
  const [showNewAlbum, setShowNewAlbum] = useState(false);
  const [showNewItem, setShowNewItem] = useState(false);
  const [showNewPost, setShowNewPost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [itemType, setItemType] = useState<GalleryItem["type"]>("photo");
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const postFileRef = useRef<HTMLInputElement>(null);

  /* Create album */
  async function createAlbum(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setError("");
    const fd = new FormData(e.currentTarget);
    const res = await fetch("/api/community/albums", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: fd.get("title"),
        description: fd.get("description") || undefined,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { albumId?: string; error?: string };
    setBusy(false);
    if (!res.ok) { setError(json.error ?? "Could not create the album."); return; }
    setAlbums((prev) => [
      ...prev,
      {
        id: json.albumId!,
        title: String(fd.get("title")),
        description: String(fd.get("description") || ""),
        coverUrl: null,
        itemCount: 0,
      },
    ]);
    setItemsByAlbum((prev) => ({ ...prev, [json.albumId!]: [] }));
    setShowNewAlbum(false);
    (e.target as HTMLFormElement).reset();
  }

  /* Deletes, after the in-page confirm */
  async function confirmDelete() {
    if (!pendingDelete) return;
    setBusy(true); setError("");
    const target = pendingDelete;
    const url =
      target.kind === "album" ? "/api/community/albums"
        : target.kind === "item" ? "/api/community/items"
          : "/api/community/trade-posts";
    const failed = await sendDelete(url, target.id);
    setBusy(false);
    setPendingDelete(null);
    if (failed) { setError(failed); return; }
    if (target.kind === "album") {
      setAlbums((prev) => prev.filter((a) => a.id !== target.id));
      if (activeAlbum === target.id) setActiveAlbum(null);
    } else if (target.kind === "item") {
      const remaining = (itemsByAlbum[target.albumId] ?? []).filter((i) => i.id !== target.id);
      setItemsByAlbum((prev) => ({ ...prev, [target.albumId]: remaining }));
      const nextCover = remaining.find((i) => i.type === "photo" && i.mediaUrl)?.mediaUrl ?? null;
      setAlbums((prev) =>
        prev.map((a) => a.id === target.albumId
          ? { ...a, itemCount: Math.max(0, a.itemCount - 1), coverUrl: nextCover }
          : a),
      );
    } else {
      setPosts((prev) => prev.filter((p) => p.id !== target.id));
    }
  }

  /* Add item to album */
  async function addItem(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeAlbum) return;
    setBusy(true); setError(""); setUploadProgress(null);
    const fd = new FormData(e.currentTarget);
    const itemType = String(fd.get("itemType"));
    const payload: Record<string, unknown> = {
      albumId: activeAlbum,
      type: itemType,
      caption: fd.get("caption") || undefined,
    };

    if (itemType === "video_link") {
      const videoUrl = String(fd.get("videoUrl") ?? "").trim();
      if (!videoEmbedUrl(videoUrl)) {
        setError("Paste a YouTube or Vimeo link.");
        setBusy(false);
        return;
      }
      payload.videoUrl = videoUrl;
    } else {
      const file = fileRef.current?.files?.[0];
      if (!file) { setError("Please select a file."); setBusy(false); return; }
      try {
        payload.filePath = await uploadFile(file, "gallery", (percent, eta) => {
          setUploadProgress(`${percent}%${eta ? ` · ${eta}` : ""}`);
        });
      } catch (err) {
        setError(storageUploadErrorMessage(err));
        setBusy(false);
        setUploadProgress(null);
        return;
      }
    }

    const res = await fetch("/api/community/items", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as { itemId?: string; mediaUrl?: string | null; error?: string };
    setBusy(false);
    setUploadProgress(null);
    if (!res.ok) { setError(json.error ?? "Could not add this item."); return; }

    const newItem: GalleryItem = {
      id: json.itemId!,
      type: itemType as GalleryItem["type"],
      mediaUrl: json.mediaUrl ?? null,
      videoUrl: itemType === "video_link" ? String(payload.videoUrl) : null,
      caption: String(fd.get("caption") || "").trim() || null,
      likeCount: 0,
    };
    setItemsByAlbum((prev) => ({
      ...prev,
      [activeAlbum]: [...(prev[activeAlbum] ?? []), newItem],
    }));
    setAlbums((prev) =>
      prev.map((a) => a.id === activeAlbum
        ? {
            ...a,
            itemCount: a.itemCount + 1,
            coverUrl: a.coverUrl ?? (newItem.type === "photo" ? newItem.mediaUrl : null),
          }
        : a),
    );
    setShowNewItem(false);
    setItemType("photo");
    (e.target as HTMLFormElement).reset();
  }

  /* Create trade post */
  async function createPost(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setError("");
    const fd = new FormData(e.currentTarget);
    let imagePath: string | undefined;
    const file = postFileRef.current?.files?.[0];
    if (file) {
      try { imagePath = await uploadFile(file, "trades"); }
      catch (err) { setError(storageUploadErrorMessage(err)); setBusy(false); return; }
    }
    const res = await fetch("/api/community/trade-posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: fd.get("body"), imagePath }),
    });
    const json = (await res.json().catch(() => ({}))) as { postId?: string; imageUrl?: string | null; error?: string };
    setBusy(false);
    if (!res.ok) { setError(json.error ?? "Could not post this trade."); return; }
    setPosts((prev) => [
      {
        id: json.postId!,
        body: String(fd.get("body")).trim(),
        imageUrl: json.imageUrl ?? null,
        createdAt: new Date().toISOString(),
        likeCount: 0,
      },
      ...prev,
    ]);
    setShowNewPost(false);
    (e.target as HTMLFormElement).reset();
  }

  const activeAlbumData = albums.find((a) => a.id === activeAlbum);
  const activeItems = activeAlbum ? (itemsByAlbum[activeAlbum] ?? []) : [];

  return (
    <div className={styles.wrapper}>
      {/* Tabs */}
      <div className={styles.tabs}>
        <button
          className={`${styles.tab} ${tab === "gallery" ? styles.tabActive : ""}`}
          onClick={() => setTab("gallery")}
          type="button"
        >
          <ImageIcon size={15} /> Gallery
        </button>
        <button
          className={`${styles.tab} ${tab === "trades" ? styles.tabActive : ""}`}
          onClick={() => setTab("trades")}
          type="button"
        >
          <TrendingUp size={15} /> Trade Board
        </button>
      </div>

      {error ? <p className={styles.error}>{error}</p> : null}

      {pendingDelete ? (
        <div className={styles.confirmBar} role="alertdialog" aria-label="Confirm delete">
          <p>
            {pendingDelete.kind === "album"
              ? `Delete the album "${pendingDelete.label}" and everything in it?`
              : pendingDelete.kind === "item"
                ? "Delete this photo or video?"
                : "Delete this trade post?"}{" "}
            Students will no longer see it. This can&apos;t be undone.
          </p>
          <div className={styles.formActions}>
            <button className={styles.cancelBtn} disabled={busy} onClick={() => setPendingDelete(null)} type="button">
              Cancel
            </button>
            <button className={styles.dangerBtn} disabled={busy} onClick={() => void confirmDelete()} type="button">
              {busy ? <Loader2 className={styles.spin} size={14} /> : <Trash2 size={14} />} Delete
            </button>
          </div>
        </div>
      ) : null}

      {/* ── Gallery tab ── */}
      {tab === "gallery" ? (
        !activeAlbum ? (
          <div>
            <div className={styles.actionRow}>
              <h2 className={styles.sectionTitle}>Albums</h2>
              <button
                className={styles.primaryBtn}
                onClick={() => setShowNewAlbum(true)}
                type="button"
              >
                <Plus size={15} /> New album
              </button>
            </div>

            {showNewAlbum ? (
              <form className={styles.form} onSubmit={createAlbum}>
                <label>
                  Album title
                  <input maxLength={120} name="title" placeholder="Cape Town Seminar — June 2025" required />
                </label>
                <label>
                  Description (optional)
                  <textarea maxLength={500} name="description" placeholder="What was this event about?" rows={2} />
                </label>
                <div className={styles.formActions}>
                  <button className={styles.cancelBtn} onClick={() => setShowNewAlbum(false)} type="button">
                    Cancel
                  </button>
                  <button className={styles.primaryBtn} disabled={busy} type="submit">
                    {busy ? <Loader2 className={styles.spin} size={14} /> : null} Create album
                  </button>
                </div>
              </form>
            ) : null}

            {albums.length === 0 ? (
              <p className={styles.empty}>No albums yet. Create one to start uploading.</p>
            ) : (
              <div className={styles.albumGrid}>
                {albums.map((album) => (
                  <div className={styles.albumCard} key={album.id}>
                    <button
                      className={styles.albumCoverBtn}
                      onClick={() => setActiveAlbum(album.id)}
                      type="button"
                    >
                      <div className={styles.albumCover}>
                        {album.coverUrl ? (
                          <Image alt="" fill sizes="200px" src={album.coverUrl} unoptimized />
                        ) : (
                          <ImageIcon size={26} />
                        )}
                      </div>
                      <p className={styles.albumTitle}>{album.title}</p>
                      <p className={styles.albumMeta}>
                        {album.itemCount} item{album.itemCount !== 1 ? "s" : ""}
                      </p>
                    </button>
                    <button
                      aria-label="Delete album"
                      className={styles.deleteBtn}
                      onClick={() => setPendingDelete({ kind: "album", id: album.id, label: album.title })}
                      type="button"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div>
            <div className={styles.actionRow}>
              <div>
                <button
                  className={styles.backBtn}
                  onClick={() => setActiveAlbum(null)}
                  type="button"
                >
                  ← Albums
                </button>
                <h2 className={styles.sectionTitle}>{activeAlbumData?.title}</h2>
              </div>
              <button
                className={styles.primaryBtn}
                onClick={() => setShowNewItem(true)}
                type="button"
              >
                <Plus size={15} /> Add media
              </button>
            </div>

            {showNewItem ? (
              <form className={styles.form} onSubmit={addItem}>
                <label>
                  Type
                  <select
                    name="itemType"
                    onChange={(e) => setItemType(e.target.value as GalleryItem["type"])}
                    value={itemType}
                  >
                    <option value="photo">Photo (upload)</option>
                    <option value="video_upload">Video (upload)</option>
                    <option value="video_link">Video (YouTube / Vimeo link)</option>
                  </select>
                </label>
                {itemType === "video_link" ? (
                  <label>
                    YouTube or Vimeo link
                    <input name="videoUrl" placeholder="https://youtube.com/watch?v=..." required type="url" />
                  </label>
                ) : (
                  <label>
                    {itemType === "photo" ? "Photo" : "Video file"}
                    <input
                      accept={itemType === "photo" ? "image/*" : "video/*"}
                      key={itemType}
                      ref={fileRef}
                      required
                      type="file"
                    />
                  </label>
                )}
                <label>
                  Caption (optional)
                  <input maxLength={300} name="caption" />
                </label>
                <div className={styles.formActions}>
                  <button className={styles.cancelBtn} onClick={() => { setShowNewItem(false); setItemType("photo"); }} type="button">
                    Cancel
                  </button>
                  <button className={styles.primaryBtn} disabled={busy} type="submit">
                    {busy ? <Loader2 className={styles.spin} size={14} /> : <UploadCloud size={14} />}
                    {busy ? (uploadProgress ? `Uploading ${uploadProgress}` : "Uploading…") : "Add"}
                  </button>
                </div>
              </form>
            ) : null}

            {activeItems.length === 0 ? (
              <p className={styles.empty}>No items yet. Add a photo or video.</p>
            ) : (
              <div className={styles.itemGrid}>
                {activeItems.map((item) => (
                  <div className={styles.itemCard} key={item.id}>
                    <div className={styles.itemThumb}>
                      {item.mediaUrl ? (
                        item.type === "photo" ? (
                          <Image alt="" fill sizes="200px" src={item.mediaUrl} unoptimized />
                        ) : (
                          <video muted playsInline src={item.mediaUrl} />
                        )
                      ) : item.type === "video_link" && item.videoUrl ? (
                        <a className={styles.videoLinkBadge} href={item.videoUrl} rel="noopener noreferrer" target="_blank">
                          ▶ Video link
                        </a>
                      ) : (
                        <div className={styles.videoLinkBadge}>Preview unavailable</div>
                      )}
                    </div>
                    <div className={styles.itemFooter}>
                      <span className={styles.itemCaption}>{item.caption ?? ""}</span>
                      <span className={styles.likes} title="Student likes">
                        <Heart size={12} /> {item.likeCount}
                      </span>
                    </div>
                    <button
                      aria-label="Delete item"
                      className={styles.deleteBtn}
                      onClick={() => setPendingDelete({ kind: "item", id: item.id, albumId: activeAlbum, label: item.caption ?? "" })}
                      type="button"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      ) : null}

      {/* ── Trade Board tab ── */}
      {tab === "trades" ? (
        <div>
          <div className={styles.actionRow}>
            <h2 className={styles.sectionTitle}>Trade posts</h2>
            <button
              className={styles.primaryBtn}
              onClick={() => setShowNewPost(true)}
              type="button"
            >
              <Plus size={15} /> Post a trade
            </button>
          </div>

          {showNewPost ? (
            <form className={styles.form} onSubmit={createPost}>
              <label>
                Trade write-up
                <textarea
                  maxLength={2000}
                  name="body"
                  placeholder="GBPUSD — took a long at 1.2740 targeting 1.2820..."
                  required
                  rows={4}
                />
              </label>
              <label>
                Screenshot (optional)
                <input accept="image/*" ref={postFileRef} type="file" />
              </label>
              <div className={styles.formActions}>
                <button className={styles.cancelBtn} onClick={() => setShowNewPost(false)} type="button">
                  Cancel
                </button>
                <button className={styles.primaryBtn} disabled={busy} type="submit">
                  {busy ? <Loader2 className={styles.spin} size={14} /> : <Sparkles size={14} />}
                  {busy ? "Posting…" : "Post trade"}
                </button>
              </div>
            </form>
          ) : null}

          {posts.length === 0 ? (
            <p className={styles.empty}>No trade posts yet.</p>
          ) : (
            <div className={styles.postList}>
              {posts.map((post) => (
                <div className={styles.postCard} key={post.id}>
                  {post.imageUrl ? (
                    <div className={styles.postImage}>
                      <Image alt="" fill sizes="600px" src={post.imageUrl} unoptimized />
                    </div>
                  ) : null}
                  <div className={styles.postBody}>
                    <p className={styles.postText}>{post.body}</p>
                    <div className={styles.postFooter}>
                      <span className={styles.postMeta}>
                        {new Date(post.createdAt).toLocaleDateString(undefined, {
                          dateStyle: "medium",
                        })}
                        <span className={styles.likes} title="Student likes">
                          <Heart size={12} /> {post.likeCount}
                        </span>
                      </span>
                      <button
                        aria-label="Delete post"
                        className={styles.deleteBtn}
                        onClick={() => setPendingDelete({ kind: "post", id: post.id, label: "" })}
                        type="button"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
