"use client";

/**
 * For a video resource with no saved thumbnail: let the browser show the
 * video's own frame (about 1s in) instead of a plain film icon. Only the
 * metadata and first frame are fetched, not the whole video.
 */
export function VideoFramePreview({ src }: { src: string }) {
  return (
    <video
      aria-hidden="true"
      muted
      playsInline
      preload="metadata"
      src={`${src}#t=1`}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        objectFit: "cover",
        pointerEvents: "none",
      }}
      tabIndex={-1}
    />
  );
}
