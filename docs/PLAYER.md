# Player architecture

The library uses the selected light or dark theme. The Now Playing dialog owns a separate dark palette so glass menus and transport controls stay legible over artwork.

- App owns the queue panel and remembered Art or Lyrics preference. PlayerStage owns the temporary MV selection, idle state and video lookup. A track change clears the MV selection.
- MotionCover mounts a muted video in the stage backdrop. Watch mode requires a resolved video ID. Artwork previews stay in the background selector. The audio element stays mounted across view changes and drives play, pause and seeks. Different music video edits can have different intros.
- The player store shares one animation-frame clock between subscribers. Lyrics finds the current line by binary search and writes progress directly to that line. Only timed words lasting at least 850 ms qualify for letter motion. Intl.Segmenter keeps graphemes together, and joined scripts retain their native shaping. Duration is an emphasis cue, not a pitch measurement.
- The stage and sidebar share Lyrics. Manual scrolling temporarily suspends the follow spring. Reduced motion keeps the paint and skips the lift and scroll spring.

Run bun run build and bun run test from the project root. With the server running on port 3876, run node tests/react-player.mjs for synthetic media, node tests/navigation.cjs for catalog links and node tests/responsive.cjs for viewport checks. Set CHROME_PATH if Chromium is installed outside Playwright.

## Visual review prompt

Review Vyune as a listener switching between discovery and focused playback. Capture both themes at 320, 390, 768, 1350 and 1920 pixels. Use an image with bright and dark regions, a long title, multiple artists, a duet and a track without an MV. Compare each revision with the previous capture at the same viewport and playback position.

1. In search, check that the chosen filter matches every row, credits lead to the right artist, covers load and the mini player leaves enough room to read the last track. Check the cover, title, artist and timeline as separate click targets.
2. On an artist page, record the first usable response and when the complete catalog arrives. Look for layout shifts, cut-off faces, hard seams below the banner, duplicate video decoders and requests that continue after navigation.
3. Open the options menu over white, black and saturated art. Check all text and separators, keyboard focus and menu edges. Verify that opening the menu causes no layout shift.
4. In Now Playing, enter browser fullscreen. Switch Art, Lyrics and MV while audio plays, then pause, seek and resume. Compare active letters with the supplied timestamps. Check the idle view, reduced motion and error recovery when media is unavailable.

Report each finding with the route, viewport, reproduction steps, screenshot and measured timing. Separate cold provider latency from cached navigation and avoid claiming responsiveness based on a still image.

Run node tests/player-visual.cjs for the live search and compact transport capture. Use VYUNE_CAPTURES=yes with tests/react-player.mjs for controlled glass and stage captures.

## Loading and playback

- Search warms the settled query, reuses cached pages and applies the same entity filter to continuation pages. Search ranking uses recording metadata and explicit labels. Unmarked synthetic music cannot be identified reliably from metadata alone.
- Artist links warm a preview. Full catalog data uses a separate cache entry so a partial response never replaces a complete discography. BannerFilm samples the displayed video for the background wash.
- Playback resolution is shared between play intent and the final click. The audio proxy stores complete bounded transfers for range reuse. On failure, a refresh can use the alternate provider path. Run bun tests/audio-stream.test.mjs and bun test tests/video-stream.test.mjs for offline byte-range checks.
- Credits use the original track first, then watch-page metadata and closely matching song results. A missing ID falls back to a filtered catalog search. Clicking the cover opens Now Playing. Clicking the title opens its release.
- Enter browser fullscreen from the stage toolbar. Browser support is detected at runtime. The player releases fullscreen when it owns the session and closes.
