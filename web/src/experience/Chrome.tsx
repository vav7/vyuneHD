import { useEffect, useState } from "react";
import { MotionConfig } from "motion/react";
import {
  Menu,
  X,
  House,
  LayoutGrid,
  Search,
  Star,
  List,
  Settings,
  AudioLines,
} from "lucide-react";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import {
  GlassDialog,
  GlassDialogTrigger,
  GlassDialogContent,
  GlassDialogTitle,
  GlassDialogClose,
  GlassDialogFooter,
} from "@/components/liquid-glass/glass-dialog";
import { Switch } from "./Controls";
import { playerStore as player } from "@/store/player";
import { GlassToaster, toast } from "@/components/liquid-glass/glass-toast";
import { Transport } from "./Transport";

const links = [
  { value: "/", label: "Home", icon: <House /> },
  { value: "/browse", label: "Browse", icon: <LayoutGrid /> },
  { value: "/search", label: "Search", icon: <Search /> },
  { value: "/favorites", label: "Favorites", icon: <Star /> },
  { value: "/queue", label: "Queue", icon: <List /> },
];
export interface ChromeProps {
  path: string;
  go: (path: string) => void;
}
export function Chrome({ path, go }: ChromeProps) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, []);
  const message = player.toast;
  useEffect(() => {
    if (message) toast(message);
  }, [message]);
  const [sound, setSound] = useState(
    () => localStorage.getItem("vy-sound") === "on",
  );
  const [light, setLight] = useState(
    () => localStorage.getItem("vy-theme") === "light",
  );
  const [compact, setCompact] = useState(
    () => matchMedia("(max-width: 639px)").matches,
  );
  const switchStyle = {
    theme: light ? "light" : "dark",
    labelSide: "left",
    size: "sm",
    color: light ? "#d60036" : "#ff375f",
    lensScale: 1.18,
  } as const;
  useEffect(() => {
    document.documentElement.dataset.vyTheme = light ? "light" : "dark";
    document.documentElement.classList.toggle("dark", !light);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", light ? "#fff" : "#0b0b0b");
    localStorage.setItem("vy-theme", light ? "light" : "dark");
  }, [light]);
  useEffect(() => {
    const mq = matchMedia("(max-width: 639px)");
    const update = () => setCompact(mq.matches);
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return (
    <MotionConfig
      reducedMotion="user"
      transition={{ type: "spring", stiffness: 340, damping: 29 }}
    >
      <GlassToaster gather={false} />
      {compact && open && (
        <button
          className="vy-scrim"
          aria-label="Dismiss menu"
          onClick={() => setOpen(false)}
        />
      )}
      <nav
        aria-label="Main navigation"
        className="vy-nav"
        data-sidebar
        data-open={open}
      >
        <div className="vy-brand">
          <AudioLines />
          Vyune
        </div>
        {compact && (
          <button
            className="vy-toggle"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
        )}
        {(!compact || open) && (
          <div className="vy-navigation">
            <GlassTabs
              size="lg"
              highlightClassName="bg-rose-500/40"
              className="vy-tabs"
              aria-label="Navigation"
              orientation="vertical"
              options={links}
              value={links.some((l) => l.value === path) ? path : null}
              onValueChange={(value) => {
                go(value);
                setOpen(false);
              }}
            />
          </div>
        )}
        <div className="vy-settings">
          <GlassDialog>
            <GlassDialogTrigger asChild>
              <button aria-label="Settings">
                <Settings aria-hidden="true" />
                {compact ? null : "Settings"}
              </button>
            </GlassDialogTrigger>
            <GlassDialogContent
              className="vy-dialog"
              tint={0.72}
              blur={19}
              dim={0.24}
            >
              <GlassDialogTitle>Player settings</GlassDialogTitle>
              <div className="preference-list">
                <Switch
                  {...switchStyle}
                  label="Light appearance"
                  checked={light}
                  onChange={setLight}
                />
                <Switch
                  {...switchStyle}
                  label="Auto DJ"
                  checked={player.autoDj}
                  onChange={player.setAutoDj}
                />
                <Switch
                  {...switchStyle}
                  label="Sound effects"
                  checked={sound}
                  onChange={(on) => {
                    setSound(on);
                    localStorage.setItem("vy-sound", on ? "on" : "off");
                  }}
                />
                <label>
                  Sleep timer{" "}
                  <select
                    aria-label="Sleep timer"
                    value={player.sleepUntil ? "active" : ""}
                    onChange={(e) =>
                      e.target.value !== "active" &&
                      player.setSleepTimer(Number(e.target.value) || null)
                    }
                  >
                    <option value="">Off</option>
                    {player.sleepUntil && (
                      <option value="active" disabled>
                        Until{" "}
                        {new Date(player.sleepUntil).toLocaleTimeString([], {
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </option>
                    )}
                    {[15, 30, 45, 60].map((n) => (
                      <option key={n} value={n}>
                        {n} minutes
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <GlassDialogFooter className="settings-actions">
                <GlassDialogClose>Done</GlassDialogClose>
              </GlassDialogFooter>
            </GlassDialogContent>
          </GlassDialog>
        </div>
      </nav>
      {!player.fullscreen && <Transport />}
    </MotionConfig>
  );
}
