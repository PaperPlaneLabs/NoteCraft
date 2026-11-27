# Glitter tip

Choose Pen, Brush or Highlighter and tap the **star beside the colour palette** to toggle glitter.
The same toggle is available in tool settings. Each tool remembers its own setting;
changing colour or switching between round/calligraphy tips keeps the toggle.
The existing palette/custom colour, width, opacity and pressure controls apply.

Glitter uses the shared canvas fallback; the native round Pen remains unchanged.
Ordinary source points and a `glitter` boolean are saved. Old glitter-tip preferences
load as round-tip plus glitter enabled; previously saved glitter nibs remain readable.
The underlying coloured stroke stays solid and both static and animated flecks are
clipped to its actual envelope (including pressure taper and calligraphy). Deterministic flecks are
regenerated for cached pages and exports; there are no saved particle arrays,
textures, additional canvases or GPU effects. Backup validation accepts this nib.
Selection and erasing use the existing freehand stroke operations.

Static rendering allocates at most 4,096 flecks per stroke, increasing spacing for
very long strokes instead of truncating them. Twinkling changes phase at 8 Hz and
stops after 3 seconds without activity. Showing a page, returning to the app,
scrolling, zooming, or completing a stroke can start a fresh burst. Scroll/zoom
bursts wait 150 ms for movement to settle, keeping effects out of the gesture.

Each visible page animates at most 48 flecks across four recently saved visible
strokes. Candidate scanning is limited to the newest 256 strokes. Very complex
strokes (over 2,048 points or native vector outlines) keep their static texture.
Flecks underneath text, study tape, or later strokes' bounds are excluded; this
conservative occlusion check may omit some otherwise visible flecks. Live drawing
uses up to 48 flecks near the latest input instead of the saved-page sample.

Offscreen/hidden pages, reduced motion, and component teardown stop timers. Idle
pages have no glitter animation timer. The existing cached page supplies the pixels
restored between frames; no extra canvas, blur, texture or continuous animation
loop is used. Selecting an editing tool stops the current burst; page changes can
start another burst once the rendered page is ready.

Automated tests cover deterministic backup/rendering, colour changes, bounded
particle counts and long-stroke coverage, partial erasing, settled pixels matching
exports, and stopping animation when idle or hidden. Saved-page tests also cover scroll
reactivation, visibility re-entry, and offscreen shutdown. Device GPU, memory and
battery consumption have not been measured for this feature.
