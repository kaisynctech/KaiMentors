"use client";

/**
 * Grabs one frame from a local video file (about 10% in, at most 3s) and
 * returns it as a JPEG, so a resource without a thumbnail still gets a
 * picture. Returns null if the browser can't decode the video in time;
 * callers should simply carry on without a thumbnail.
 */
export async function captureVideoFrame(file: File, maxWidth = 640): Promise<Blob | null> {
  if (typeof document === "undefined") return null;
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;

  const wait = (event: string) =>
    new Promise<void>((resolve, reject) => {
      video.addEventListener(event, () => resolve(), { once: true });
      video.addEventListener("error", () => reject(new Error("decode")), { once: true });
    });
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error("timeout")), 10000),
  );

  try {
    await Promise.race([wait("loadedmetadata"), timeout]);
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    video.currentTime = Math.min(3, Math.max(0.1, duration * 0.1));
    await Promise.race([wait("seeked"), timeout]);
    if (!video.videoWidth || !video.videoHeight) return null;

    const scale = Math.min(1, maxWidth / video.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.82),
    );
  } catch {
    return null;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
