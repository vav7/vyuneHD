# Vyune Studio v1.11.7 — weighted controls and source selector

This pass extends the v1.11.6 visual patch. The public base is f5ba5f4.
The whole shared icon adapter is now Phosphor React 2.1.10 (MIT), with explicit bold/filled optical weights and direct per-glyph imports. A small original rounded transport path uses the same 24-unit grid for play/pause and classic skip. The Vyune logo remains unchanged. Framework7's icon dependency has been removed.

## Library selection
- [Phosphor React](https://github.com/phosphor-icons/react): six independently designed weights, named vector components; better match for the bolder style than putting strokes over existing fill paths.
- [Base UI](https://base-ui.com/react/components/menu): existing 1.10.0 dependency, controlled RadioGroup, RadioItemIndicator, arrow navigation, Escape, focus return, collision-aware positioning. The lyrics source is a genuine single-selection menu.
- [Motion](https://motion.dev/examples/react-base-toggle-group): shared layout spring for the corner active lens; no extra per-frame layout loop.
- [Framework7](https://framework7.io/docs/icons.html): useful iOS-inspired library, but fixed glyph optical weights were the constraint here. The full Framework7 application framework would require replacing existing routing and interaction primitives.
- [Glass HQ](https://github.com/Glass-HQ/liquid-glass): promising real WebGL2 refraction with worker renderer and CSS fallback, but benchmark its capture/render cost separately on the actual Intel UHD system before production adoption. [Glassy Liquid](https://github.com/9und30/glassy-liquid) similarly includes optical and CSS fallback paths. The current repo already contains experimental shader implementations. Do not stack renderers just for visual decoration.

## Actual implementation
The shipped surface is an optical CSS approximation, not Apple's private renderer or a claim of exact pixel reproduction. Translucent artwork-aware tint, directionally illuminated rim, capsule geometry and a spring-driven selection lens give a consistent material. Only the container blurs; pressed glyphs scale briefly and the selected lens slides. Supports reduced motion and reduced transparency. Fullscreen and mini dock preserve playback and geometry.

The source trigger shows actual selected provider, exposes choices in one click, and keeps Automatic / named providers, sync type, selected check, loading/retry state and exact-captions handling. No extra source search mechanism or media fetch behavior changed.

## Acceptance
- Existing compact 668×56 desktop dock, 366×58 mobile dock.
- Five direct transport actions, favorite, settings and volume; corner mode groups preserved.
- Lyrics source choice persists and escape closes the keyboard-operated menu.
- Art mode remains one synchronized lyric line.
- Verify with synthetic cover/lyrics fixtures and no network media playback; Windows hardware performance and live services still need user-side validation.
