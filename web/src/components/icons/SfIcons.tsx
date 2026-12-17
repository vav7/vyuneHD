import { lazy, Suspense } from "react";
import * as fallback from "lucide-react";
import type { LucideProps } from "lucide-react";
import * as player from "../../experience/PlayerSymbols";

const Apple = /Mac|iPhone|iPad|iPod/.test(navigator.platform)
  ? lazy(() => import("./AppleSymbol"))
  : null;

function symbol(name: React.ComponentProps<typeof import("./AppleSymbol").default>["name"], Icon: React.ComponentType<LucideProps>) {
  if (!Apple) return Icon;
  const Glyph = Apple;
  return function SymbolIcon(props: LucideProps) {
    return (
      <Suspense fallback={<Icon {...props} />}>
        <Glyph name={name} size={props.size} className={props.className} fill={props.fill} />
      </Suspense>
    );
  };
}

export const ChevronDown = symbol("ChevronDown", fallback.ChevronDown);
export const Star = symbol("Star", fallback.Star);
export const Play = symbol("Play", fallback.Play);
export const Shuffle = symbol("Shuffle", fallback.Shuffle);
export const Radio = symbol("Radio", fallback.Radio);
export const ChevronLeft = symbol("ChevronLeft", fallback.ChevronLeft);
export const Menu = symbol("Menu", fallback.Menu);
export const X = symbol("X", fallback.X);
export const House = symbol("House", fallback.House);
export const LayoutGrid = symbol("LayoutGrid", fallback.LayoutGrid);
export const Search = symbol("Search", fallback.Search);
export const Settings = symbol("Settings", fallback.Settings);
export const AudioLines = symbol("AudioLines", fallback.AudioLines);
export const Ellipsis = symbol("Ellipsis", fallback.Ellipsis);
export const Music2 = symbol("Music2", fallback.Music2);
export const ArrowUp = symbol("ArrowUp", fallback.ArrowUp);
export const ArrowDown = symbol("ArrowDown", fallback.ArrowDown);
export const Check = symbol("Check", fallback.Check);
export const Maximize = symbol("Maximize", fallback.Maximize);
export const Minimize = symbol("Minimize", fallback.Minimize);
export const ChevronRight = symbol("ChevronRight", fallback.ChevronRight);
export const Disc3 = symbol("Disc3", fallback.Disc3);
export const Link2 = symbol("Link2", fallback.Link2);
export const ListEnd = symbol("ListEnd", fallback.ListEnd);
export const ListStart = symbol("ListStart", fallback.ListStart);
export const MicVocal = symbol("MicVocal", fallback.MicVocal);
export const Volume = symbol("Volume", fallback.Volume);
export const Volume1 = symbol("Volume1", fallback.Volume1);
export const Volume2 = symbol("Volume2", fallback.Volume2);
export const VolumeX = symbol("VolumeX", fallback.VolumeX);
export const List = symbol("List", fallback.List);
export const Repeat = symbol("Repeat", fallback.Repeat);
export const Repeat1 = symbol("Repeat1", fallback.Repeat1);
export const LyricsSymbol = symbol("LyricsSymbol", player.LyricsSymbol);
export function TransportSymbol({ name }: React.ComponentProps<typeof player.TransportSymbol>) {
  const original = <player.TransportSymbol name={name} />;
  return Apple ? <Suspense fallback={original}><Apple name={name} /></Suspense> : original;
}
