import { useEffect, useState } from "react";
import { selectionSpring } from "./motion";
import { motion, MotionConfig } from "motion/react";
import {
  House,
  LayoutGrid,
  Search,
  Star,
  Settings,
  VyuneMark,
} from "@/components/icons/SfIcons";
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

];
export interface ChromeProps {
  path: string;
  go: (path: string) => void;
}
export function Chrome({ path, go }: ChromeProps) {
  const [opaque, setOpaque] = useState(() => localStorage.getItem("vy-opaque") === "true");
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)");
    const update = () => {
      document.documentElement.toggleAttribute("data-opaque", opaque || media.matches);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [opaque]);
  const selected = links.some(link => link.value === path) ? path : history.state?.tab ?? "/browse";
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
      ?.setAttribute("content", light ? "#f7f7f8" : "#141416");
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
      transition={selectionSpring}
    >
      <GlassToaster gather={false} />
      <nav
        aria-label="Main navigation"
        className="vy-nav"
        data-sidebar
      >
        <div className="vy-brand">
          <VyuneMark />
          Vyune
        </div>
        <div className="vy-navigation">
          <div className="vy-tabs">
            {links.map(link => (
              <a key={link.value} href={link.value}
                aria-current={selected === link.value ? "page" : undefined}
                onPointerEnter={() => void import("./Library").catch(() => {})}
                onFocus={() => void import("./Library").catch(() => {})}
                onClick={event => {
                  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
                  event.preventDefault();
                  go(link.value);
                }}>
                {selected === link.value && <motion.span layoutId="navigation-selection" data-glass-highlight="" />}
                {link.icon}<span>{link.label}</span>
              </a>
            ))}
          </div>
        </div>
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
                <Switch {...switchStyle} label="Reduce transparency" checked={opaque}
                  onChange={value => {
                    localStorage.setItem("vy-opaque", String(value));
                    setOpaque(value);
                  }} />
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
      <Transport />
    </MotionConfig>
  );
}
