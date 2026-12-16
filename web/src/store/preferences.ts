import { useSyncExternalStore } from "react";
type Options = {
  source: string;
  mv: string | null;
  lineMotion: "staggered" | "uniform" | "instant";
  noBlur: boolean;
  offset: number;
  liveArtwork: boolean;
};
let state: Options = {
  source: "",
  mv: null,
  lineMotion: "staggered",
  noBlur: false,
  offset: 0,
  liveArtwork: localStorage.getItem("vy-live-art") !== "off",
};
const events = new EventTarget();
export function change(patch: Partial<Options>) {
  if (patch.liveArtwork !== undefined)
    localStorage.setItem("vy-live-art", patch.liveArtwork ? "on" : "off");
  state = { ...state, ...patch };
  events.dispatchEvent(new Event("change"));
}
function subscribe(f: () => void) {
  events.addEventListener("change", f);
  return () => events.removeEventListener("change", f);
}
export const useOptions = () => useSyncExternalStore(subscribe, () => state);
