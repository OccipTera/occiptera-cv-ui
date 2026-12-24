/**
 * A small poster frame of a chosen video: a JPEG data URL of the frame at min(1, duration/2),
 * or null when the browser cannot read one (an error, no 2d context, or no answer within five
 * seconds). Best effort: it never blocks or delays the upload, and the object URL is always freed.
 */
export function readVideoPoster(file: File): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    let settled = false;
    const finish = (poster: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(poster);
    };
    const timer = setTimeout(() => finish(null), 5000);
    video.onloadedmetadata = () => {
      // The middle of a short video, or one second of a longer one.
      const at = Number.isFinite(video.duration) ? Math.min(1, video.duration / 2) : 0;
      video.currentTime = at;
    };
    video.onseeked = () => {
      if (!video.videoWidth || !video.videoHeight) {
        finish(null);
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = Math.max(1, Math.round((160 * video.videoHeight) / video.videoWidth));
      const context = canvas.getContext('2d');
      if (!context) {
        finish(null);
        return;
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      finish(canvas.toDataURL('image/jpeg', 0.7));
    };
    video.onerror = () => finish(null);
    video.src = url;
  });
}