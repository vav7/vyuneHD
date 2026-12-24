import { lazy, Suspense, type ComponentProps, type ReactNode } from "react";
import { motion } from "motion/react";
import { playerSpring } from "./motion";

const Layer = lazy(() => import("@/components/liquid-glass/glass-layer"));

export function Lens() {
  return (
    <Suspense fallback={null}>
      <Layer material="clear" blur={8} />
    </Suspense>
  );
}

export function ActionGroup({
  children,
  layoutId,
}: {
  children: ReactNode;
  layoutId?: string;
}) {
  return (
    <motion.div
      role="group"
      aria-label="Playback controls"
      layoutId={layoutId}
      transition={playerSpring}
      className="vy-actions vy-transport"
    >
      {children}
    </motion.div>
  );
}

// Keep the native input, ref and pointer capture so transport ticks never render React.
export function Range(props: ComponentProps<"input">) {
  return <input {...props} type="range" className="signature-range" />;
}
