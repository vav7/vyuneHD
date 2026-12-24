# Development comparison

Adapted from [bilalgursen/liquid-glass at 38ed8b9](https://github.com/bilalgursen/liquid-glass/tree/38ed8b9b2792e80cc6878230f395318a9c1d4d61/src/components/liquid-glass) under the included MIT license.

Only Board.tsx imports this directory. The production controls continue to use the existing Vyune implementation in the parent folder. This copy keeps the new renderer and its implicit global state isolated for the comparison.

The full shader blocked a cold start on Intel UHD D3D11. This proof retains the upstream hybrid surface, edge bend, frost and tone functions with eight samples and a single rounded lens. It omits the general multi-object fragment path and honors Vyune's opaque setting. Do not use this reduced program for merging, stacked surfaces or full-page effects.

Run bun run dev:web and append /?board to the development origin. The two sides compare the play button, slider thumb and selection lens. Menu, search and switch behavior is shared. The controls have local state and issue no play commands.

Run bun tests/signature.mjs --board to build the development version and exercise it with installed Chrome. This writes development assets into dist. Follow with bun run build for production, then bun run test and bun tests/signature.mjs. Set VYUNE_BENCH_ARTIFACTS to choose the screenshot directory. Add --endurance to the production screenshot command for a 30-cycle Home player check.
