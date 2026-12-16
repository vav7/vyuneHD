import { artistLink } from "@/components/music/links";
import {
  GlassDropdownMenu as Menu,
  GlassDropdownMenuContent as Content,
  GlassDropdownMenuItem as Item,
  GlassDropdownMenuSeparator as Separator,
  GlassDropdownMenuTrigger as Trigger,
} from "@/components/liquid-glass/glass-dropdown-menu";
import {
  Disc3,
  Ellipsis,
  Link2,
  ListEnd,
  ListStart,
  MicVocal,
  Radio,
  Star,
} from "lucide-react";
import { playerStore as p } from "@/store/player";
import type { Track } from "@/lib/types";
import { go } from "./Music";
export default function TrackMenu({ track: t }: { track: Track }) {
  const artistUrl = artistLink(
    t.artistIds?.[0]?.startsWith("UC") ? t.artistIds[0] : null,
    t.artists[0] || "",
  );
  return (
    <Menu tempo="quick" over="edge">
      <Trigger asChild>
        <button aria-label="More options" className="vy-more">
          <Ellipsis />
        </button>
      </Trigger>
      <Content
        className="song-menu"
        aria-label="Player options"
        align="end"
        sideOffset={6}
      >
        <Item onSelect={() => p.enqueueNext(t)}>
          <ListStart aria-hidden />
          Play next
        </Item>
        <Item onSelect={() => p.enqueue(t)}>
          <ListEnd aria-hidden />
          Add to queue
        </Item>
        <Item onSelect={() => p.startRadio(t)}>
          <Radio aria-hidden />
          Start radio
        </Item>
        <Separator />
        <Item onSelect={() => p.toggleFavorite(t)}>
          <Star
            aria-hidden
            fill={p.isFavorite(t.id) ? "currentColor" : "none"}
          />
          {p.isFavorite(t.id) ? "Remove from favorites" : "Add to favorites"}
        </Item>
        {artistUrl && (
          <Item
            onSelect={() => {
              p.setFullscreen(false);
              go(artistUrl);
            }}
          >
            <MicVocal aria-hidden />
            Go to artist
          </Item>
        )}
        {t.albumId && (
          <Item
            onSelect={() => {
              p.setFullscreen(false);
              go("/album/" + encodeURIComponent(t.albumId!));
            }}
          >
            <Disc3 aria-hidden />
            Go to album
          </Item>
        )}
        <Separator />
        <Item
          onSelect={async () => {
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
        </Item>
      </Content>
    </Menu>
  );
}
