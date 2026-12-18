import { useRef, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
export default function LongList({
  height, initialScroll,
  count,
  row,
}: {
  height: number; initialScroll: number;
  count: number;
  row: (i: number) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const list = useVirtualizer({
    count, initialOffset: initialScroll,
    getScrollElement: () => box.current,
    estimateSize: () => height,
    overscan: 5,
  });
  return (
    <div className="vy-list" ref={box} data-large>
      <div style={{ height: list.getTotalSize(), position: "relative" }}>
        {list.getVirtualItems().map((v) => (
          <div
            key={v.index}
            style={{ position: "absolute", width: "100%", top: v.start }}
          >
            {row(v.index)}
          </div>
        ))}
      </div>
    </div>
  );
}
