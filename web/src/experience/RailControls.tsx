import { useRef, useEffect, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "@/components/icons/SfIcons";

export function RailControls({
  rail,
  title,
  chart = false,
}: {
  rail: RefObject<HTMLDivElement | null>;
  title: string;
  chart?: boolean;
}) {
  const nav = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = rail.current,
      controls = nav.current;
    if (
      !box ||
      !controls ||
      (chart && !box.parentElement?.classList.contains("vy-chart"))
    )
      return;
    let maxScroll = 0;
    const measure = () => {
      const art = box.querySelector(".lockup-frame,.vy-scene") || box;
      const bounds = art.getBoundingClientRect();
      maxScroll = box.scrollWidth - box.clientWidth;
      controls.style.top =
        bounds.top +
        bounds.height / 2 -
        controls.parentElement!.getBoundingClientRect().top +
        "px";
    };
    const edges = () => {
      const { scrollLeft } = box;
      const previous = String(scrollLeft > 1);
      const next = String(scrollLeft < maxScroll - 1);
      if (controls.dataset.previous !== previous) controls.dataset.previous = previous;
      if (controls.dataset.next !== next) controls.dataset.next = next;
    };
    let frame = 0;
    let dirty = true;
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        if (dirty) measure();
        dirty = false;
        edges();
      });
    };
    const invalidate = () => {
      dirty = true;
      schedule();
    };
    const observer = new ResizeObserver(invalidate);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    box.addEventListener("scroll", schedule, { passive: true });
    const changes = new MutationObserver(invalidate);
    changes.observe(box, { childList: true });
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      observer.disconnect();
      box.removeEventListener("scroll", schedule);
    };
  }, [chart, rail, title]);
  function move(dir: number) {
    const box = rail.current;
    if (!box) return;
    const width =
      box.clientWidth - 2 * parseFloat(getComputedStyle(box).paddingLeft);
    const step =
      (box.firstElementChild?.clientWidth || width) +
      (parseFloat(getComputedStyle(box).columnGap) || 0);
    box.scrollBy({
      left: dir * Math.max(1, Math.round(width / step)) * step,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  return (
    <div className="edge-controls" ref={nav}>
      <button aria-label={"Previous " + title} onClick={() => move(-1)}>
        <ChevronLeft />
      </button>
      <button aria-label={"Next " + title} onClick={() => move(1)}>
        <ChevronRight />
      </button>
    </div>
  );
}
