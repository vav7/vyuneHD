export function cinemaScale(pixels: Uint8ClampedArray) {
  const rows = new Float32Array(90);
  let sum = 0;
  for (let y = 0; y < 90; y++) {
    for (let x = 32; x < 128; x++) {
      const i = (160 * y + x) * 4;
      rows[y] += (pixels[i] * .2126 + pixels[i + 1] * .7152 + pixels[i + 2] * .0722) / 96;
    }
    sum += rows[y];
  }
  if (sum / 90 < 18) return 1;
  let top = 0, bottom = 0;
  while (top <= 22 && rows[top] < 14) top++;
  while (bottom <= 22 && rows[89 - bottom] < 14) bottom++;
  if (Math.min(top, bottom) < 7 || Math.max(top, bottom) > 22 || Math.abs(top - bottom) > 2) return 1;
  return Math.min(1.38, 90 / (90 - top - bottom));
}
