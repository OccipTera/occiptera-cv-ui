export interface VideoFacts {
  duration: number;
  width: number;
  height: number;
}

/**
 * The facts a chosen video reports about itself: its length and its pixel size, read from the file's
 * own metadata. Resolves null when the browser cannot read them (an error, or no answer within five
 * seconds), so a call never blocks or delays the upload. The object URL is always freed.
 */
export function readVideoFacts(file: File): Promise<VideoFacts | null> {
  return new Promise<VideoFacts | null>((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    let settled = false;
    const finish = (facts: VideoFacts | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(facts);
    };
    const timer = setTimeout(() => finish(null), 5000);
    video.onloadedmetadata = () => finish({ duration: video.duration, width: video.videoWidth, height: video.videoHeight });
    video.onerror = () => finish(null);
    video.src = url;
  });
}
