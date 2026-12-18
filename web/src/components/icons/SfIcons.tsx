import type { ComponentType, SVGProps } from "react";
import F7ChevronDown from "framework7-icons/react/esm/ChevronDown.js";
import F7PlayFill from "framework7-icons/react/esm/PlayFill.js";
import F7Shuffle from "framework7-icons/react/esm/Shuffle.js";
import F7DotRadiowavesLeftRight from "framework7-icons/react/esm/DotRadiowavesLeftRight.js";
import F7ChevronLeft from "framework7-icons/react/esm/ChevronLeft.js";
import F7Bars from "framework7-icons/react/esm/Bars.js";
import F7Xmark from "framework7-icons/react/esm/Xmark.js";
import F7House from "framework7-icons/react/esm/House.js";
import F7SquareGrid2x2 from "framework7-icons/react/esm/SquareGrid2x2.js";
import F7Search from "framework7-icons/react/esm/Search.js";
import F7Gear from "framework7-icons/react/esm/Gear.js";
import F7Waveform from "framework7-icons/react/esm/Waveform.js";
import F7Ellipsis from "framework7-icons/react/esm/Ellipsis.js";
import F7MusicNote2 from "framework7-icons/react/esm/MusicNote2.js";
import F7ArrowUp from "framework7-icons/react/esm/ArrowUp.js";
import F7ArrowDown from "framework7-icons/react/esm/ArrowDown.js";
import F7Checkmark from "framework7-icons/react/esm/Checkmark.js";
import F7ArrowUpLeftArrowDownRight from "framework7-icons/react/esm/ArrowUpLeftArrowDownRight.js";
import F7ArrowDownRightArrowUpLeft from "framework7-icons/react/esm/ArrowDownRightArrowUpLeft.js";
import F7ChevronRight from "framework7-icons/react/esm/ChevronRight.js";
import F7SmallcircleCircle from "framework7-icons/react/esm/SmallcircleCircle.js";
import F7Link from "framework7-icons/react/esm/Link.js";
import F7TextAppend from "framework7-icons/react/esm/TextAppend.js";
import F7TextInsert from "framework7-icons/react/esm/TextInsert.js";
import F7MicFill from "framework7-icons/react/esm/MicFill.js";
import F7SpeakerFill from "framework7-icons/react/esm/SpeakerFill.js";
import F7Speaker1Fill from "framework7-icons/react/esm/Speaker1Fill.js";
import F7Speaker2Fill from "framework7-icons/react/esm/Speaker2Fill.js";
import F7SpeakerSlashFill from "framework7-icons/react/esm/SpeakerSlashFill.js";
import F7ListBullet from "framework7-icons/react/esm/ListBullet.js";
import F7Repeat from "framework7-icons/react/esm/Repeat.js";
import F7Repeat1 from "framework7-icons/react/esm/Repeat1.js";
import F7QuoteBubbleFill from "framework7-icons/react/esm/QuoteBubbleFill.js";
import F7Info from "framework7-icons/react/esm/InfoCircle.js";
import F7Share from "framework7-icons/react/esm/SquareArrowUp.js";
import F7Star from "framework7-icons/react/esm/Star.js";
import F7StarFill from "framework7-icons/react/esm/StarFill.js";
import F7BackwardFill from "framework7-icons/react/esm/BackwardFill.js";
import F7ForwardFill from "framework7-icons/react/esm/ForwardFill.js";
import F7PauseFill from "framework7-icons/react/esm/PauseFill.js";

type Props = SVGProps<SVGSVGElement> & { size?: number | string };

function symbol(Glyph: ComponentType<SVGProps<SVGSVGElement>>) {
  return function Icon({ size = 24, ...props }: Props) {
    return <Glyph aria-hidden width={size} height={size} {...props} />;
  };
}

export const ChevronDown = symbol(F7ChevronDown);
export const Play = symbol(F7PlayFill);
export const Shuffle = symbol(F7Shuffle);
export const Radio = symbol(F7DotRadiowavesLeftRight);
export const ChevronLeft = symbol(F7ChevronLeft);
export const Menu = symbol(F7Bars);
export const X = symbol(F7Xmark);
export const House = symbol(F7House);
export const LayoutGrid = symbol(F7SquareGrid2x2);
export const Search = symbol(F7Search);
export const Settings = symbol(F7Gear);
export const AudioLines = symbol(F7Waveform);
export const Ellipsis = symbol(F7Ellipsis);
export const Music2 = symbol(F7MusicNote2);
export const ArrowUp = symbol(F7ArrowUp);
export const ArrowDown = symbol(F7ArrowDown);
export const Check = symbol(F7Checkmark);
export const Maximize = symbol(F7ArrowUpLeftArrowDownRight);
export const Minimize = symbol(F7ArrowDownRightArrowUpLeft);
export const ChevronRight = symbol(F7ChevronRight);
export const Disc3 = symbol(F7SmallcircleCircle);
export const Link2 = symbol(F7Link);
export const ListEnd = symbol(F7TextAppend);
export const ListStart = symbol(F7TextInsert);
export const MicVocal = symbol(F7MicFill);
export const Volume = symbol(F7SpeakerFill);
export const Volume1 = symbol(F7Speaker1Fill);
export const Volume2 = symbol(F7Speaker2Fill);
export const VolumeX = symbol(F7SpeakerSlashFill);
export const Info = symbol(F7Info);
export const Share = symbol(F7Share);
export const List = symbol(F7ListBullet);
export const Repeat = symbol(F7Repeat);
export const Repeat1 = symbol(F7Repeat1);
export const LyricsSymbol = symbol(F7QuoteBubbleFill);

const Outline = symbol(F7Star);
const Filled = symbol(F7StarFill);
export function Star({ fill, ...props }: Props) {
  const Icon = fill && fill !== "none" ? Filled : Outline;
  return <Icon {...props} />;
}

const transport = { previous: F7BackwardFill, next: F7ForwardFill, play: F7PlayFill, pause: F7PauseFill };
export function TransportSymbol({ name }: { name: keyof typeof transport }) {
  const Glyph = transport[name];
  return <Glyph aria-hidden />;
}

export function VyuneMark() { return <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 22" fill="currentColor"><path d="M0 3h5.5L11 16 16.5 3H22l-9 17H9zM9 3h4l-2 8z"/></svg>; }
