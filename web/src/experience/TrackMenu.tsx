import { artistLink } from "@/components/music/links";
import { Menu } from "@base-ui/react/menu";
import { ContextMenu } from "@base-ui/react/context-menu";
import type { ReactElement } from "react";
import {
  Disc3,
  Ellipsis,
  Link2,
  ListEnd,
  ListStart,
  MicVocal,
  Radio,
} from "@/components/icons/SfIcons";
import { playerStore as p } from "@/store/player";
import type { Track } from "@/lib/types";
import { go } from "./Music";
import { DesktopSurfaceGlass } from "./OpticalGlass";
function Actions({ track: t }: { track: Track }) {
  const artistUrl = artistLink(t.artistIds?.[0], t.artists[0] || "");
  return (
    <>
        <Menu.Item onClick={() => p.enqueueNext(t)}>
          <ListStart aria-hidden />
          Play next
        </Menu.Item>
        <Menu.Item onClick={() => p.enqueue(t)}>
          <ListEnd aria-hidden />
          Add to queue
        </Menu.Item>
        <Menu.Item onClick={() => p.startRadio(t)}>
          <Radio aria-hidden />
          Start radio
        </Menu.Item>
        <Menu.Separator />

        {artistUrl && (
          <Menu.Item
            onClick={() => {
              p.setFullscreen(false);
              go(artistUrl);
            }}
          >
            <MicVocal aria-hidden />
            Go to artist
          </Menu.Item>
        )}
        {t.albumId && (
          <Menu.Item
            onClick={() => {
              p.setFullscreen(false);
              go("/album/" + encodeURIComponent(t.albumId!));
            }}
          >
            <Disc3 aria-hidden />
            Go to album
          </Menu.Item>
        )}
        <Menu.Separator />
        <Menu.Item
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                location.origin + "/t/" + encodeURIComponent(t.id),
              );
              p.showToast("Link copied");
            } catch {
              p.showToast("Could not copy link");
            }
          }}
        >
          <Link2 aria-hidden />
          Copy song link
        </Menu.Item>
    </>
  );
}

export default function TrackMenu({track}: {track: Track}) {
  return <Menu.Root>
    <Menu.Trigger aria-label="More options" className="vy-more"><Ellipsis /></Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner className="menu-anchor" align="end" sideOffset={6}>
        <Menu.Popup data-glass-host className="song-menu shared-salon-surface" aria-label="Player options">
          <DesktopSurfaceGlass/><Actions track={track}/>
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>;
}

export function TrackContext({track, children}: {track: Track; children: ReactElement}) {
  return <ContextMenu.Root>
    <ContextMenu.Trigger render={children} />
    <ContextMenu.Portal>
      <ContextMenu.Positioner className="menu-anchor">
        <ContextMenu.Popup data-glass-host className="song-menu shared-salon-surface" aria-label="Track actions">
          <DesktopSurfaceGlass/><Actions track={track}/>
        </ContextMenu.Popup>
      </ContextMenu.Positioner>
    </ContextMenu.Portal>
  </ContextMenu.Root>;
}
