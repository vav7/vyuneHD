let context: AudioContext | undefined;
export function tap() {
  if (
    navigator.userActivation?.hasBeenActive &&
    matchMedia("(pointer: coarse)").matches
  )
    navigator.vibrate?.(8);
  if (localStorage.getItem("vy-sound") !== "on" || !window.AudioContext) return;
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume();
  const osc = context.createOscillator();
  const gain = context.createGain();
  const now = context.currentTime;
  osc.frequency.setValueAtTime(640, now);
  osc.frequency.exponentialRampToValueAtTime(280, now + 0.045);
  gain.gain.setValueAtTime(0.036, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
  osc.connect(gain).connect(context.destination);
  osc.start(now);
  osc.stop(now + 0.055);
}
