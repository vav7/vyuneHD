import {
  Switch as LensSwitch,
  type SwitchProps,
} from "@/components/liquid-glass/controls/Switch";

const supported = !!document.createElement("canvas").getContext("webgl2");
export function Switch(props: SwitchProps) {
  if (supported) return <LensSwitch {...props} />;
  return (
    <label className="switch-fallback">
      {props.label}
      <input
        type="checkbox"
        role="switch"
        disabled={props.disabled}
        checked={props.checked}
        onChange={(e) => props.onChange?.(e.target.checked)}
      />
    </label>
  );
}
