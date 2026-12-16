import { useRef, useEffect, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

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
    const measure = () => {
      const art = box.querySelector(".lockup-frame,.vy-scene") || box;
      const bounds = art.getBoundingClientRect();
      controls.style.top =
        bounds.top +
        bounds.height / 2 -
        controls.parentElement!.getBoundingClientRect().top +
        "px";
    };
    const edges = () => {
      controls.dataset.previous = String(box.scrollLeft > 1);
      controls.dataset.next = String(
        box.scrollLeft + box.clientWidth < box.scrollWidth - 1,
      );
    };
    const observer = new ResizeObserver(() => {
      measure();
      edges();
    });
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    box.addEventListener("scroll", edges, { passive: true });
    const changes = new MutationObserver(() => {
      measure();
      edges();
    });
    changes.observe(box, { childList: true });
    measure();
    edges();
    return () => {
      changes.disconnect();
      observer.disconnect();
      box.removeEventListener("scroll", edges);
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
