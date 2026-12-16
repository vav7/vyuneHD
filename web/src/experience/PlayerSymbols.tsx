// Filled transport glyphs share a 24-unit grid. Rounded nodes stay legible at 18px.
const play =
  "M5 4.37C5 2.62 6.59 1.82 8.1 2.71L21.2 10.4C22.6 11.21 22.6 12.79 21.2 13.6L8.1 21.29C6.59 22.18 5 21.38 5 19.63Z";
const skip =
  "M1 6Q1 3.66 3.07 4.97L11.64 10.59Q12.03 10.85 12.1 11.02V6Q12.1 3.66 14.17 4.97L22.74 10.59Q24.75 12 22.74 13.41L14.17 19.03Q12.1 20.34 12.1 18V12.98L11.64 13.41L3.07 19.03Q1 20.34 1 18Z";

export function TransportSymbol({
  name,
}: {
  name: "previous" | "next" | "play" | "pause";
}) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {name === "pause" ? (
        <>
          <rect x="4.5" y="2.4" width="5.6" height="19.2" rx="1.6" />
          <rect x="13.9" y="2.4" width="5.6" height="19.2" rx="1.6" />
        </>
      ) : (
        <path
          d={name === "play" ? play : skip}
          transform={
            name === "previous" ? "translate(24 0) scale(-1 1)" : undefined
          }
        />
      )}
    </svg>
  );
}

export function LyricsSymbol() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path
        d="M6.4 3.1h11.2q4 0 4 4v7q0 4-4 4h-6.8l-5.6 3.6v-3.8q-2.8-.55-2.8-3.8v-7q0-4 4-4Z"
        stroke="currentColor"
        fill="none"
        strokeLinejoin="round"
      />
      <path d="M7 9.2a2.1 2.1 0 0 1 4.2 0c0 2.5-1.2 4-3.3 5l-.7-1.2c1.1-.6 1.8-1.3 1.9-1.9A2 2 0 0 1 7 9.2Zm6 0a2.1 2.1 0 0 1 4.2 0c0 2.5-1.2 4-3.3 5l-.7-1.2c1.1-.6 1.8-1.3 1.9-1.9A2 2 0 0 1 13 9.2Z" />
    </svg>
  );
}
