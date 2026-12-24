import { useState } from "react";
import { motion, MotionConfig } from "motion/react";
import { TransportSymbol, Ellipsis } from "@/components/icons/SfIcons";
import {
  GlassDropdownMenu as Menu,
  GlassDropdownMenuTrigger as Trigger,
  GlassDropdownMenuContent as Content,
  GlassDropdownMenuItem as Item,
} from "@/components/liquid-glass/glass-dropdown-menu";
import { Switch } from "./Controls";
import { selectionSpring } from "./motion";
import HybridLayer from "@/components/liquid-glass/proof/glass-layer";
import { ActionGroup, Lens, Range } from "./Signature";

const opaque = document.documentElement.toggleAttribute(
  "data-opaque",
  localStorage.getItem("vy-opaque") === "true" ||
    matchMedia(
      "(prefers-reduced-transparency: reduce), (forced-colors: active)",
    ).matches,
);

const boardStyles = `
.proof-board {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  min-height: 100dvh;
  max-height: 100dvh;
  overflow: auto;
  gap: 24px;
  padding: 6vw;
  align-content: center;
  background: radial-gradient(ellipse at 70% 60%, #384672, #0e1014);
  color: white;
}
.proof-board[data-scene="Daylight"] {
  background: linear-gradient(35deg, #fed, #eefaff);
}
.proof-board[data-scene="Vivid"] {
  background: linear-gradient(35deg, #d22a67, #773aff 50%, #fb882f);
}
.proof-board :is(header, section) {
  background: #10141cc9;
  padding: 28px;
  border-radius: 24px;
  display: grid;
  gap: 24px;
}
.proof-board header {
  grid-column: 1/-1;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
.proof-board h1 {
  margin: 0 auto 0 0;
  font-size: 26px;
}
.proof-board :is([role="group"], .board-search) {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}
.proof-board button {
  position: relative;
  display: grid;
  place-items: center;
  border-radius: 30px;
  min-width: 48px;
  height: 48px;
  padding-inline: 16px;
}
.proof-board button:is(:hover, [aria-pressed="true"]),
.proof-board .vy-play {
  background: #ffffff26;
}
.proof-board button > span {
  position: absolute;
  inset: 0;
  border-radius: inherit;
}
.proof-board b {
  position: relative;
  font-weight: 500;
}
.proof-board input[type="search"] {
  background: #0004;
  border-radius: 24px;
  padding: 12px 18px;
  flex: 1;
  min-width: 0;
}
.board-range {
  display: block;
  position: relative;
  height: 6px;
  margin: 22px 12px;
  border-radius: 6px;
  background: #ffffff4a;
}
.board-fill {
  display: block;
  height: 100%;
  background: #fff;
  border-radius: inherit;
}
.board-thumb {
  position: absolute;
  top: 50%;
  width: 32px;
  height: 24px;
  transform: translate(-50%, -50%);
  isolation: isolate;
  border-radius: 18px;
  box-shadow:
    inset 0 1px 2px white,
    0 2px 8px #0004;
  background: #ffffff90;
  pointer-events: none;
}
.board-range:has(:active) .board-thumb {
  width: 42px;
  height: 30px;
  background: #ffffff55;
}
.board-range:focus-within {
  outline: 2px solid white;
  outline-offset: 12px;
}
.proof-board .signature-range {
  position: absolute;
  inset: -16px -8px;
  width: calc(100% + 16px);
  height: 38px;
  opacity: 0;
  cursor: ew-resize;
}
.proof-board button > span {
  isolation: isolate;
}
.proof-board [role="group"][aria-label="View"] {
  padding: 4px;
  background: #0003;
  border-radius: 32px;
}
.proof-board [aria-label="View"] button {
  flex: 1;
}
[data-opaque] .board-range .board-thumb {
  background: white;
}
[data-opaque] .proof-board :is(header, section) {
  background: #181b20;
}
.proof-board [aria-label="View"] button > span::after {
  content: "";
  position: absolute;
  inset: 1px;
  border-radius: inherit;
  background: #0e101483;
}
@media (max-width: 820px) {
  .proof-board[data-scene] {
    grid-template-columns: 1fr;
    align-content: start;
  }
}
`;

function Material({ hybrid }: { hybrid: boolean }) {
  if (opaque) return null;
  return hybrid ? <HybridLayer surface="hybrid" /> : <Lens />;
}

function Sample({ hybrid }: { hybrid: boolean }) {
  const [playing, play] = useState(false);
  const [level, setLevel] = useState(46);
  const [auto, setAuto] = useState(false);
  const [view, select] = useState("Art");
  const [query, search] = useState("");
  const name = hybrid ? "Hybrid" : "Liquid";
  return (
    <section aria-label={name}>
      <h2>{name}</h2>
      <ActionGroup>
        <button aria-label="Previous" onClick={() => setLevel(0)}>
          <TransportSymbol name="previous" />
        </button>
        <button
          aria-label={playing ? "Pause" : "Play"}
          className="vy-play"
          onClick={() => play(!playing)}
        >
          <Material hybrid={hybrid} />
          <TransportSymbol name={playing ? "pause" : "play"} />
        </button>
        <button aria-label="Next" onClick={() => setLevel(100)}>
          <TransportSymbol name="next" />
        </button>
      </ActionGroup>
      <label>
        Position · {level}%
        <span className="board-range">
          <span className="board-fill" style={{ width: level + "%" }} />
          <span
            className="board-thumb"
            aria-hidden
            style={{ left: level + "%" }}
          >
            <Material hybrid={hybrid} />
          </span>
          <Range
            aria-label="Position"
            value={level}
            onChange={(e) => setLevel(e.target.valueAsNumber)}
          />
        </span>
      </label>
      <div role="group" aria-label="View">
        {["Art", "Lyrics", "Video"].map((v) => (
          <button key={v} aria-pressed={v === view} onClick={() => select(v)}>
            {v === view && (
              <motion.span layoutId={name} transition={selectionSpring}>
                <Material hybrid={hybrid} />
              </motion.span>
            )}
            <b>{v}</b>
          </button>
        ))}
      </div>
      <div className="board-search">
        <input
          type="search"
          aria-label="Search"
          placeholder="Search music"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <Menu tempo="quick" over="edge">
          <Trigger asChild>
            <button aria-label="Options">
              <Ellipsis />
            </button>
          </Trigger>
          <Content className="song-menu" aria-label="Options" align="end">
            <Item onSelect={() => setLevel(0)}>Restart</Item>
            <Item onSelect={() => search("")}>Clear search</Item>
          </Content>
        </Menu>
      </div>
      <Switch label="Auto DJ" theme="dark" checked={auto} onChange={setAuto} />
    </section>
  );
}

export function Board() {
  const [scene, setScene] = useState("Midnight");
  return (
    <MotionConfig reducedMotion="user">
      <style>{boardStyles}</style>
      <main className="proof-board" data-scene={scene}>
        <header>
          <h1>Vyune / Controls</h1>
          {["Midnight", "Daylight", "Vivid"].map((s) => (
            <button
              key={s}
              aria-pressed={scene === s}
              onClick={() => setScene(s)}
            >
              {s}
            </button>
          ))}
        </header>
        <Sample hybrid={false} />
        <Sample hybrid />
      </main>
    </MotionConfig>
  );
}
