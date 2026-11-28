# Tablet design reference

NoteCraft uses the Notewise handwriting editor as a visual reference: a quiet header, two toolbar rows, centred tools, a wide paper canvas, and an optional page strip. It uses its own name, icons, sample notes, and vector illustrations.

References inspected on 7 October 2026:

- [Notewise official site](https://notewise.dev/)
- [Official tablet editor screenshot](https://uploads-ssl.webflow.com/635a9932fde1723ea336ecd0/635aa72f9bbf9146e31647fb_Group%2057%20%283%29-p-1080.png)
- [Official tool overview](https://uploads-ssl.webflow.com/6492e8ac0e7f9205c01e831b/6493332a433562b27367de17_all_tools.png)
- [Tauri frontend guidance](https://v2.tauri.app/start/frontend/)
- [Tauri mobile prerequisites](https://v2.tauri.app/start/prerequisites/)

## Tablet interaction

- Landscape is the primary workspace; portrait keeps the same tools and collapses library navigation to an icon rail.
- Pointer events provide stylus pressure and coalesced samples where available. Perfect Freehand turns points into smooth stroke outlines. Completed ink is cached on a canvas; live ink uses animation frames.
- Two fingers zoom and pan. Stylus only mode lets a single finger pan. Touch events are suppressed while pen events are active and briefly afterwards; this is a heuristic, not a native palm rejection engine.
- Touch targets grow on coarse pointer devices. Paper patterns, ink colours, width choices, and page navigation stay near the writing surface.
- The Android system back button uses browser history to return from a notebook to the library.
- Export opens Android's share sheet. The user chooses where to save or share; no destination is selected automatically.

## Current scope

This is a working first version, not full Notewise feature parity. Native stylus latency, hover behaviour, palm rejection, and share-sheet behaviour need testing on a physical Android tablet. Missing features include handwriting recognition, cloud sync, audio recording, native low-latency ink, arbitrary object/image transforms, rich text, handwriting search, and real-time collaboration.

PDF pages are imported as fitted raster backgrounds. Exported PDFs preserve the appearance of the page, but text and ink are flattened. Original searchable PDF text, links, and vector annotations are not retained in exports.
