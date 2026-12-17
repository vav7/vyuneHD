import SFIcon from "@bradleyhodges/sfsymbols-react/unstyled";
import { sfChevronDown } from "@bradleyhodges/sfsymbols/sfChevronDown";
import { sfHeart } from "@bradleyhodges/sfsymbols/sfHeart";
import { sfPlayFill } from "@bradleyhodges/sfsymbols/sfPlayFill";
import { sfShuffle } from "@bradleyhodges/sfsymbols/sfShuffle";
import { sfDotRadiowavesLeftAndRight } from "@bradleyhodges/sfsymbols/sfDotRadiowavesLeftAndRight";
import { sfChevronLeft } from "@bradleyhodges/sfsymbols/sfChevronLeft";
import { sfLine3Horizontal } from "@bradleyhodges/sfsymbols/sfLine3Horizontal";
import { sfXmark } from "@bradleyhodges/sfsymbols/sfXmark";
import { sfHouseFill } from "@bradleyhodges/sfsymbols/sfHouseFill";
import { sfPlaySquareStackFill } from "@bradleyhodges/sfsymbols/sfPlaySquareStackFill";
import { sfMagnifyingglass } from "@bradleyhodges/sfsymbols/sfMagnifyingglass";
import { sfGearshapeFill } from "@bradleyhodges/sfsymbols/sfGearshapeFill";
import { sfWaveform } from "@bradleyhodges/sfsymbols/sfWaveform";
import { sfEllipsis } from "@bradleyhodges/sfsymbols/sfEllipsis";
import { sfMusicNoteList } from "@bradleyhodges/sfsymbols/sfMusicNoteList";
import { sfArrowUp } from "@bradleyhodges/sfsymbols/sfArrowUp";
import { sfArrowDown } from "@bradleyhodges/sfsymbols/sfArrowDown";
import { sfCheckmark } from "@bradleyhodges/sfsymbols/sfCheckmark";
import { sfArrowUpLeftAndArrowDownRight } from "@bradleyhodges/sfsymbols/sfArrowUpLeftAndArrowDownRight";
import { sfArrowDownRightAndArrowUpLeft } from "@bradleyhodges/sfsymbols/sfArrowDownRightAndArrowUpLeft";
import { sfChevronRight } from "@bradleyhodges/sfsymbols/sfChevronRight";
import { sfOpticaldisc } from "@bradleyhodges/sfsymbols/sfOpticaldisc";
import { sfLink } from "@bradleyhodges/sfsymbols/sfLink";
import { sfTextAppend } from "@bradleyhodges/sfsymbols/sfTextAppend";
import { sfTextInsert } from "@bradleyhodges/sfsymbols/sfTextInsert";
import { sfMicrophoneFill } from "@bradleyhodges/sfsymbols/sfMicrophoneFill";
import { sfSpeakerWave1Fill } from "@bradleyhodges/sfsymbols/sfSpeakerWave1Fill";
import { sfSpeakerWave2Fill } from "@bradleyhodges/sfsymbols/sfSpeakerWave2Fill";
import { sfSpeakerWave3Fill } from "@bradleyhodges/sfsymbols/sfSpeakerWave3Fill";
import { sfSpeakerSlashFill } from "@bradleyhodges/sfsymbols/sfSpeakerSlashFill";
import { sfListBullet } from "@bradleyhodges/sfsymbols/sfListBullet";
import { sfRepeat } from "@bradleyhodges/sfsymbols/sfRepeat";
import { sfRepeat1 } from "@bradleyhodges/sfsymbols/sfRepeat1";
import { sfHeartFill } from "@bradleyhodges/sfsymbols/sfHeartFill";
import { sfQuoteBubbleFill } from "@bradleyhodges/sfsymbols/sfQuoteBubbleFill";
import { sfBackwardFill } from "@bradleyhodges/sfsymbols/sfBackwardFill";
import { sfForwardFill } from "@bradleyhodges/sfsymbols/sfForwardFill";
import { sfPauseFill } from "@bradleyhodges/sfsymbols/sfPauseFill";

const symbols = {
  ChevronDown: sfChevronDown,
  Star: sfHeart,
  Play: sfPlayFill,
  Shuffle: sfShuffle,
  Radio: sfDotRadiowavesLeftAndRight,
  ChevronLeft: sfChevronLeft,
  Menu: sfLine3Horizontal,
  X: sfXmark,
  House: sfHouseFill,
  LayoutGrid: sfPlaySquareStackFill,
  Search: sfMagnifyingglass,
  Settings: sfGearshapeFill,
  AudioLines: sfWaveform,
  Ellipsis: sfEllipsis,
  Music2: sfMusicNoteList,
  ArrowUp: sfArrowUp,
  ArrowDown: sfArrowDown,
  Check: sfCheckmark,
  Maximize: sfArrowUpLeftAndArrowDownRight,
  Minimize: sfArrowDownRightAndArrowUpLeft,
  ChevronRight: sfChevronRight,
  Disc3: sfOpticaldisc,
  Link2: sfLink,
  ListEnd: sfTextAppend,
  ListStart: sfTextInsert,
  MicVocal: sfMicrophoneFill,
  Volume: sfSpeakerWave1Fill,
  Volume1: sfSpeakerWave2Fill,
  Volume2: sfSpeakerWave3Fill,
  VolumeX: sfSpeakerSlashFill,
  List: sfListBullet,
  Repeat: sfRepeat,
  Repeat1: sfRepeat1,
  StarFill: sfHeartFill,
  LyricsSymbol: sfQuoteBubbleFill,
  previous: sfBackwardFill,
  next: sfForwardFill,
  play: sfPlayFill,
  pause: sfPauseFill,
};

export default function AppleSymbol({ name, size = 24, className, fill }: {
  name: keyof typeof symbols;
  size?: number | string;
  className?: string;
  fill?: string;
}) {
  const icon = name === "Star" && fill === "currentColor" ? symbols.StarFill : symbols[name];
  return <SFIcon icon={icon} width={size} height={size} className={className} color="currentColor" aria-hidden />;
}
