# NoteCraft tablet guide

[Back to NoteCraft](../README.md)

## Writing tools and settings

Tap the named tool button beside the width presets to open **Writing settings**, or tap an already selected drawing tool again. **Tool** opens directly to colour, width, opacity, and the options for that tool, with a colour/width sample. Each writing tool retains its own preferences. **Stylus** groups pressure, stabilization, shortcuts, and calibration. Minimum contact pressure is under **Advanced contact settings**. **Workspace** contains theme, paper dimming, and top/bottom toolbar placement.

The settings categories and Done button stay visible while the content scrolls. Compact screens use horizontal category navigation. Tool labels appear on wider screens. Open **Insert** for images, text, sticky notes, tables, stickers, and study tape. Selecting a writing tool brings its button into view. The eraser shows its current target beside its width and offers a target selector in the quick controls.

Drawing controls float over the scrolling notebook instead of taking up a separate header. The compact main row keeps writing tools in reach, with ink controls directly below it. Open **Notebook options** to rename or favorite the current notebook. Top and bottom toolbar placement remain available in Writing settings. Page jumps, Fit page and saved notebook positions account for the floating toolbar so the resumed writing is visible below it.

## Stylus controls and alignment

Open **Settings & backup → Test & adjust stylus** on the home page, or the same button in **Writing settings → Stylus**. Move ink up/down/left/right in 1 px steps, or type half-pixel values, within ±20 px. The scratch pad uses the notebook canvas and current pen settings. Switch between **No offset** (grey) and **Adjusted** (blue), then scribble or tap the targets. Existing test strokes stay in place as you change the correction. Scratch strokes never enter your notebooks. Choose **Save offset** to apply the correction or **Cancel** to discard the draft. The correction is saved on this device for new stylus input across every notebook, including erasing, shapes and selection. It stays the same size on screen at different page zoom levels, uses CSS pixels, and leaves mouse/touch coordinates and existing notes unchanged. Reset both axes to zero and save to disable it. A fixed offset helps a consistent tip misalignment. It cannot fully correct an angle-dependent gap or ink that trails behind a moving pen.

Open **Writing settings → Stylus** to set stabilization, pressure-sensitive width, pressure response, the minimum contact pressure and the pen/eraser shortcut. Stabilization defaults to 15% for closer tracking. Increasing it steadies small hand movements. Pressure response above 1 makes light contact produce wider ink. Keep the contact threshold at 0 unless unwanted marks appear. Raising it can exclude light strokes. These controls affect new strokes and are saved on the device.

Live and saved ink use the same endpoint rendering, so lifting the pen does not reshape the stroke. Drawing repaints only the affected region, and completed strokes on handwriting pages are added to the cached page without rebuilding all earlier ink. Pages with typed text or study tape rebuild on save to preserve their layer order. Undo, erasing, page templates and zoom still rebuild the page as needed.

Android handles standard stylus button events and OnePlus's `PENCIL_DOUBLE_CLICK` broadcast. The OnePlus integration uses its normal double-click receiver permission and accepts the broadcast only from system components holding OnePlus's sender permission. The shortcut returns to the previous Pen, Brush or Highlighter, can be disabled, and completes ongoing ink before switching. Barrel double-tap was verified in both directions on a OnePlus Pad 3. Availability on other tablets depends on their firmware and stylus gesture configuration.

Pen, brush and highlighter outlines use continuous curves. The notebook canvas redraws at the display resolution when fitting or zooming the page, keeping thin ink sharper on high-resolution tablets. Extreme zoom uses a bounded canvas buffer to limit memory use.

For writing adjustments, tap the active Pen or Brush again, or open **Writing settings**. Each tool remembers its own **Smoothing**, width, opacity and round/calligraphy tip. In the **Stylus** tab, turn on the switch that lets you write with the pen and pan with your fingers.

For the opt-in Android handwriting engine and its supported tools, see [Jetpack Ink](jetpack-ink.md).

## Editing, annotation, and search

The drawing tools float over the notebook. On smaller tablets, swipe the tool row to reach every tool. Undo and redo stay visible. The toolbar can collapse or move to the bottom through **Writing settings → Workspace**.

- Brush and calligraphy pen tips, a fading laser pointer, more shapes, fill, opacity, smoothing, and separate remembered colours and widths for each drawing tool.
- Partial ink erasing, whole-stroke erasing, highlighter-only erasing, and an option to erase all object types.
- Images placed on the page, editable sticky notes and tables, eight vector stickers, and study tape. Tape hides content. Tap it with Pan or Reading mode to reveal it.
- Lasso selects ink, text and objects. Drag to move, resize with − / +, duplicate, cut, copy, paste, or delete. The notebook clipboard keeps the last ten selections until the editor closes.
- Notebook search finds typed text, sticky-note text, table cells and embedded text from newly imported PDFs. Select a PDF result to scroll to its line. Reading mode uses the stylus and fingers to pan without drawing.
- Long-press a page thumbnail to add, rename or remove its bookmark. Saved bookmarks appear at the top of the page navigator.
- With Pen, draw a line, circle or arrow in a single stroke, hold the tip still for about half a second, then lift to snap it into an editable shape.
- Light, dark and system themes, with optional paper dimming. Preferences persist on the device. Paper dimming affects viewing only. The saved/exported colours stay intact.
- Zoom menu with **Fit page to screen**, **Fit width**, 50%, **80%**, 100%, 125%, 150%, 200%, a slider, and custom values from 20–400%. 100% uses the selected page format's logical size (820 px wide for portrait A4). Fit modes recalculate on tablet rotation, page size and sidebar changes. Manual zoom stays fixed.

Old notebook backups remain compatible. New objects are editable in backups and included in PNG/PDF exports. Scanned PDFs require OCR to gain a text layer before import.

PDF import accepts up to 50 pages and 30 MB. Images are capped at 20 MB. Imported PDF pages use raster backgrounds and store available text separately for search. PDF export flattens page content. NoteCraft backups preserve editable stroke data and text.

On Android, use **Open with → NoteCraft** in Files or another app to import a PDF into a new notebook. Use the Android share sheet to save or share PDF, PNG, and editable notebook backups. Windows uses a native save dialog.

## Pages and zoom

Notebook pages are stacked vertically. Scroll or pan down to continue onto the next sheet. **Add page** appends a sheet and scrolls to it. Tap the page counter to show the navigator, jump to a page thumbnail, or organize pages into sections.

Each page keeps its own drawings, template and undo history. Only pages near the viewport and an ongoing drawing/pan gesture keep their full-resolution drawing surfaces mounted. Fit modes use the notebook's largest page dimensions so mixed page sizes do not change the zoom as you scroll.

Each notebook remembers its page, position within the page, zoom, and zoom lock on this device. Use the padlock beside the zoom percentage to hold the current magnification. Pinch, Ctrl+wheel, zoom shortcuts, and zoom controls cannot change it until unlocked. Panning and scrolling remain available. Locking a fitted view freezes its current scale, including across rotation and window resizing. Reopening restores that view, including horizontal panning when zoomed in. Position is saved after scrolling, when leaving the notebook, and when the app goes into the background. The saved page follows its ID if pages are inserted before it. If it is deleted, the nearest remaining page is used. View positions do not change notebook contents or backups.

## Paper templates

Open **Notebook options → Page template**. A live preview and categorized gallery offer 12 patterns: Blank, Rule, Grid, Dot, Hexagonal Grid, Cornell A/B, Legal, Engineering Grid, Music Score, Guitar Tablature and Guitar Score. Paper colour is independent of the interface theme. White, cream, sand, blue, charcoal, black and arbitrary colours are available. Density, line width and automatic/custom line colours are saved per page.

Choose A4, A5, Letter, Legal or Square, in portrait or landscape. These sizes control the canvas, zoom fitting, previews and the physical page dimensions of PDF exports. 100% uses the selected format's logical canvas dimensions (820 px wide for portrait A4). Optional proportional fitting keeps existing ink, text and objects within a new page size.

Apply to the current page or all existing pages. Each page has its own undo history. New pages inherit the current page's complete template without its annotations. Changes remain a draft until **Apply template**. Custom backgrounds accept PNG/JPEG/WebP images or the first page of a PDF, with fit/fill options. Existing imported backgrounds can be preserved when applying built-in paper. Template data is included in notebook backups. Older backups still load.

## Notebook backups and storage

Native notes use `library.sqlite3`, with separate records for notebook/page metadata, strokes, text, and objects. Image/background data is stored once in an attachment table. Completed edits are batched on a 250 ms deadline and applied by a background writer in atomic transactions, using WAL and full synchronization. Continuous writing does not postpone completed strokes indefinitely. The Saved indicator follows a successful commit. Failed saves keep their pending batch for an idempotent retry. Concurrent writers are checked by revision so a stale window cannot overwrite newer notes.

Existing `library.json` notes migrate automatically in one transaction. The JSON file is preserved unchanged as the pre-migration copy. Subsequent edits live in SQLite. Browser libraries migrate from the old single IndexedDB record to individual records while retaining the original record. Editable `.notetaker` JSON exports/imports keep their existing format. Use the app's export for a portable backup. Copying only a live SQLite database file can miss data in its WAL.

Completed page data is immutable. New strokes reuse existing point arrays, and undo stores the changed items and metadata rather than deep copies of entire pages. Storage order keys allow an eraser to remove or split an early stroke without rewriting every later stroke. Unreferenced native attachments are reclaimed when the database is next opened, after the previous session's undo history has ended.

## Android build notes

The generated Android project is checked in at `src-tauri/gen/android`. Keep `ExportPlugin.kt` and its FileProvider configuration when updating that project. Set `ANDROID_HOME`, `NDK_HOME`, and `JAVA_HOME` to your installed toolchains. Kotlin incremental compilation is disabled to avoid cross-drive cache failures when the checkout and Cargo cache use different Windows drives.
