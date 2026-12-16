// Probe only the opening frames. Symmetric edges and two matching samples
// avoid stretching a single dark scene or the fade from black.
export function fitCinema(video: HTMLVideoElement) {
  const canvas = document.createElement("canvas");
  const w = (canvas.width = 128);
  const h = (canvas.height = 96);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  let previous = 0;
  let attempts = 0;
  let timer: number | undefined;
  function sample() {
    if (!ctx || !video.videoHeight) return;
    const aspect = video.videoWidth / video.videoHeight;
    if (aspect > 1.81) video.dataset.cinema = "true";
    if (aspect < 1.3) return;
    let pixels: Uint8ClampedArray;
    try {
      ctx.drawImage(video, 0, 0, w, h);
      pixels = ctx.getImageData(0, 0, w, h).data;
    } catch {
      // Cross-origin previews may permit playback but block frame reads.
      return;
    }
    function bright(y: number) {
      let count = 0;
      for (let x = 5; x < w - 5; x++) {
        const i = (y * w + x) * 4;
        if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 25) count++;
      }
      return count;
    }
    let top = 0,
      bottom = 0;
    while (top < 22 && bright(top) < 4) top++;
    while (bottom < 22 && bright(h - 1 - bottom) < 4) bottom++;
    const edge = Math.min(top, bottom);
    if (
      edge >= 3 &&
      edge < 21 &&
      Math.abs(top - bottom) <= 1 &&
      bright(top + 1) > 24 &&
      bright(h - bottom - 2) > 24
    ) {
      if (Math.abs(previous - edge) <= 1) {
        video.dataset.cinema = "true";
        video.style.setProperty("--cinema-y", String(h / (h - 2 * (edge + 1))));
        return;
      }
      previous = edge;
    } else previous = 0;
    if (++attempts < 7) timer = window.setTimeout(sample, 100);
  }
  video.addEventListener("playing", sample, { once: true });
  return () => {
    video.removeEventListener("playing", sample);
    window.clearTimeout(timer);
    delete video.dataset.cinema;
    video.style.removeProperty("--cinema-y");
  };
}
