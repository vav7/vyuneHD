import { lazy, Suspense } from "react";
import type { GlassButtonProps } from "@/components/liquid-glass/glass-button";
const Button = lazy(() => import("@/components/liquid-glass/glass-button"));

// Reserve the button geometry while its optical renderer loads.
export function GlassButton(props: GlassButtonProps) {
  return (
    <Suspense
      fallback={
        <button disabled className={"vy-pending " + (props.className || "")}>
          {props.children}
        </button>
      }
    >
      <Button {...props} />
    </Suspense>
  );
}
