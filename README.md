# NoteCraft

An Android tablet first handwriting app built with **Tauri 2, Svelte 5, TypeScript, and Vite**. Windows uses the same interface. The editor follows Notewise's paper and toolbar layout, with original branding and editable sample notes. See [the design references](docs/design-reference.md).

## Run the preview

```powershell
npm install
npm run dev
```

Open `http://localhost:1420`. The browser preview stores notes in IndexedDB. The native Android and Windows apps store notes in SQLite in their private application data directory. Browser and native app libraries are separate; Settings can export and import a backup between them.

## Incremental storage

Native notes use `library.sqlite3`, with separate records for notebook/page metadata, strokes, text, and objects. Image/background data is stored once in an attachment table. Completed edits are batched on a 250 ms deadline and applied by a background writer in atomic transactions, using WAL and full synchronization. Continuous writing does not postpone completed strokes indefinitely. The Saved indicator follows a successful commit; failed saves keep their pending batch for an idempotent retry. Concurrent writers are checked by revision so a stale window cannot overwrite newer notes.

Existing `library.json` notes migrate automatically in one transaction. The JSON file is preserved unchanged as the pre-migration copy; subsequent edits live in SQLite. Browser libraries migrate from the old single IndexedDB record to individual records while retaining the original record. Editable `.notetaker` JSON exports/imports keep their existing format. Use the app's export for a portable backup; copying only a live SQLite database file can miss data in its WAL.

Completed page data is immutable. New strokes reuse existing point arrays, and undo stores the changed items and metadata rather than deep copies of entire pages. Storage order keys allow an eraser to remove or split an early stroke without rewriting every later stroke. Unreferenced native attachments are reclaimed when the database is next opened, after the previous session's undo history has ended.

## Android tablet

Published [GitHub Releases](https://github.com/SujithChristopher/NoteCraft/releases) build and attach `NoteCraft-android-arm64.apk` for ARM64 tablets. The workflow runs when a release is published.

The release APK uses a temporary signing key generated on the runner. Export a notebook backup before switching from an existing installation or an earlier release APK. Android requires matching signing keys to install an update over an existing app.


Android Studio's SDK, platform tools, NDK, Java, and Rust Android targets are needed. Follow [Tauri's Android setup](https://v2.tauri.app/start/prerequisites/#android). The generated Android project is included under `src-tauri/gen/android`; it targets the locally installed Android SDK 36 and NDK 29.0.13846066. Keep the custom `ExportPlugin.kt` and FileProvider configuration when updating the generated project.

```powershell
# With an emulator or a connected tablet
npm run android:dev

# Installable debug APK for ARM64 tablets (debug key, no Play publishing)
npm run tauri -- android build --debug --apk --target aarch64

# Release build; configure Android signing before distributing
npm run android:build
```

The debug APK is written under `src-tauri/gen/android/app/build/outputs/apk/`. `ANDROID_HOME`, `NDK_HOME`, and `JAVA_HOME` must point to valid installed toolchains. A native Android share sheet exports PDFs, page images, and notebook backups using a scoped FileProvider.

To annotate a PDF from Files or another Android app, choose **Open with → NoteCraft**. NoteCraft imports a copy into a new notebook and opens it for writing.

If the project is on a different Windows drive from the Cargo cache, Kotlin incremental compilation is disabled in this project's Gradle properties to avoid cross-drive cache failures.

## Windows

```powershell
npm run desktop:dev
npm run tauri -- build
```

Windows requires MSVC Build Tools and WebView2. Exports use the native save dialog.

## What works

- Notebooks, folders, favorites, search, sorting, grid/list views, and recoverable trash.
- Pressure-aware ink, highlighter, stroke eraser, lasso selection and movement, shapes, and plain/handwritten text.
- Per-page undo/redo, page creation and duplication, paper templates and colours.
- Finger drawing, stylus only mode, two-finger zoom/pan, and keyboard shortcuts.
- Image and PDF import; PNG and multipage PDF export.
- Automatic offline persistence and notebook backup import/export.

## Writing tools and settings

Tap the named tool button beside the width presets to open **Writing settings**, or tap an already selected drawing tool again. **Tool** opens directly to colour, width, opacity, and the options for that tool, with a colour/width sample. Each writing tool retains its own preferences. **Stylus** groups pressure, stabilization, shortcuts, and calibration; minimum contact pressure is under **Advanced contact settings**. **Workspace** contains theme, paper dimming, and top/bottom toolbar placement.

The settings categories and Done button stay visible while the content scrolls. Compact screens use horizontal category navigation. Tool labels appear on wider screens; **All tools** provides a labeled grid of writing and insert tools on smaller screens. Selecting a writing tool brings its button into view. The eraser shows its current target beside its width and offers a target selector in the quick controls. Browser checks cover landscape, portrait, and compact layouts; physical tablet validation of this UI update is pending.

## Tablet toolbar update (0.2)

The toolbar now uses floating capsules inspired by the supplied Notewise reference. On smaller tablets, swipe the tool row to reach every tool. Undo and redo stay visible. The toolbar can collapse or move to the bottom through **Writing settings → Workspace**.

- Brush and calligraphy pen tips, a fading laser pointer, more shapes, fill, opacity, smoothing, and separate remembered colours and widths for each drawing tool.
- Partial ink erasing, whole-stroke erasing, highlighter-only erasing, and an option to erase all object types.
- Images placed on the page, editable sticky notes and tables, eight vector stickers, and study tape. Tape hides content; tap it with Pan or Reading mode to reveal it.
- Lasso selects ink, text and objects. Drag to move, resize with − / +, duplicate, cut, copy, paste, or delete. The notebook clipboard keeps the last ten selections until the editor closes.
- Notebook search finds typed text, sticky-note text, table cells and embedded text from newly imported PDFs. Select a PDF result to scroll to its line. Reading mode uses the stylus and fingers to pan without drawing.
- Long-press a page thumbnail to add, rename or remove its bookmark. Saved bookmarks appear at the top of the page navigator.
- With Pen, draw a line, circle or arrow in a single stroke, hold the tip still for about half a second, then lift to snap it into an editable shape.
- Light, dark and system themes, with optional paper dimming. Preferences persist on the device. Paper dimming affects viewing only; the saved/exported colours stay intact.
- Zoom menu with **Fit page to screen**, **Fit width**, 50%, **80%**, 100%, 125%, 150%, 200%, a slider, and custom values from 20–400%. 100% uses the selected page format's logical size (820 px wide for portrait A4). Fit modes recalculate on tablet rotation, page size and sidebar changes; manual zoom stays fixed.

Old notebook backups remain compatible. New objects are editable in backups and included in PNG/PDF exports. Scanned PDFs require OCR to gain a text layer before import.

PDF import accepts up to 50 pages and 30 MB. Images are capped at 20 MB. Imported PDF pages use raster backgrounds and store available text separately for search. PDF export flattens page content. NoteCraft backups preserve editable stroke data and text. Jetpack Ink handwriting received successful hands-on feedback on the OnePlus Pad 3; other devices still need validation.

## Android native ink: Jetpack Ink

**Jetpack Ink is the preferred engine for future Android handwriting work.** On 3 November 2026, after testing the installed build on the OnePlus Pad 3, the user reported that it “works very well” and chose to continue with Jetpack Ink. See the [architecture decision and implementation notes](docs/jetpack-ink.md).

The current Android toggle is **Writing settings → Stylus → Native ink (experimental)**. Jetpack Ink 1.1.0-alpha11 handles live stylus movement in an Android overlay, requests unbuffered pen input, and uses Android motion prediction. This prerelease includes the upstream graphics-resource cleanup fix needed after scrolling/zooming exhausted memory on the OnePlus Pad 3. Only finished real input points and the finished vector outline cross into the notebook. The native preview remains visible until WebView confirms the replacement canvas frame is ready.

Native ink currently applies to the **round Pen at 100% opacity**. Brush, highlighter, calligraphy, translucent ink, dimmed paper, mouse/finger drawing, and other tools use the existing canvas path. The native pen has its own smoothing and brush shape; the standard Smoothing/Stabilization controls continue to govern standard ink. Pressure response, contact threshold, color, width, and screen-space stylus offsets apply to native input. Switching tools, undo/redo, exports, and leaving the notebook wait for native strokes to finish.

New native strokes retain their actual Ink vector geometry for display, reload, Windows/browser rendering, PNG/PDF export, selection, resizing, copy/paste, and both eraser modes. Existing strokes are unchanged. Partial erasing clips the saved geometry, including holes and disconnected pieces. Editable backups retain the additional geometry; older app builds may display those strokes differently using their source points. Prediction points are never saved.

The feature is enabled on the tested tablet. Fresh installations remain opt-in, and an explicitly saved preference is respected. Simulated stylus checks exercise input, cancellation, offsets, repeated strokes, and native-to-canvas handoff in a private debug-only scratch activity. The integration passed 87 frontend tests and 6 tablet checks. Hands-on feedback confirms the writing experience; physical pen-to-screen latency has not been measured, so 10–20 ms remains an unverified target.

## Floating tablet toolbar (0.3.5)

Drawing controls float over the scrolling notebook instead of taking up a separate header. The compact main row keeps writing tools in reach, with ink controls directly below it. On smaller screens, **All tools → Add to page** opens images, text, sticky notes, stickers, tables and study tape; wider screens show those tools in the main row. The notebook name and save indicator are in the footer, and Favorites is in Notebook options. Top and bottom toolbar placement remain available in Writing settings. Page jumps, Fit page and saved notebook positions account for the floating toolbar so the resumed writing is visible below it.

## Resume notebook position (0.3.4)

Each notebook remembers its page, position within the page, zoom, and zoom lock on this device. Use the padlock beside the zoom percentage to hold the current magnification; pinch, Ctrl+wheel, zoom shortcuts, and zoom controls cannot change it until unlocked. Panning and scrolling remain available. Locking a fitted view freezes its current scale, including across rotation and window resizing. Reopening restores that view, including horizontal panning when zoomed in. Position is saved after scrolling, when leaving the notebook, and when the app goes into the background. The saved page follows its ID if pages are inserted before it; if it is deleted, the nearest remaining page is used. View positions do not change notebook contents or backups.

## Stylus controls and responsive ink (0.3.3)

**Stylus alignment:** Open **Settings & backup → Test & adjust stylus** on the home page, or the same button in **Writing settings → Stylus**. Move ink up/down/left/right in 1 px steps, or type half-pixel values, within ±20 px. The scratch pad uses the notebook canvas and current pen settings; switch between **No offset** (grey) and **Adjusted** (blue), then scribble or tap the targets. Existing test strokes stay in place as you change the correction. Scratch strokes never enter your notebooks. Changes affect notebooks only after **Save offset**; Cancel discards the draft. The correction is saved on this device for new stylus input across every notebook, including erasing, shapes and selection. It stays the same size on screen at different page zoom levels, uses CSS pixels, and leaves mouse/touch coordinates and existing notes unchanged. Reset both axes to zero and save to disable it. A fixed offset helps a consistent tip misalignment; it cannot fully correct an angle-dependent gap or ink that trails behind a moving pen.

Open **Writing settings → Stylus** to set stabilization, pressure-sensitive width, pressure response, the minimum contact pressure and the pen/eraser shortcut. Stabilization defaults to 15% for closer tracking; increasing it steadies small hand movements. Pressure response above 1 makes light contact produce wider ink. Keep the contact threshold at 0 unless unwanted marks appear; raising it can exclude light strokes. These controls affect new strokes and are saved on the device.

Live and saved ink use the same endpoint rendering, so lifting the pen does not reshape the stroke. Drawing repaints only the affected region, and completed strokes on handwriting pages are added to the cached page without rebuilding all earlier ink. Pages with typed text or study tape rebuild on save to preserve their layer order. Undo, erasing, page templates and zoom still rebuild the page as needed.

Android handles standard stylus button events and OnePlus's `PENCIL_DOUBLE_CLICK` broadcast. The OnePlus integration uses its normal double-click receiver permission and accepts the broadcast only from system components holding OnePlus's sender permission. The shortcut returns to the previous Pen, Brush or Highlighter, can be disabled, and completes ongoing ink before switching. Barrel double-tap was verified in both directions on a OnePlus Pad 3. Availability on other tablets depends on their firmware and stylus gesture configuration.

## Scrollable notebook pages (0.3.2)

Notebook pages are stacked vertically. Scroll or pan down to continue onto the next sheet; **Add page** appends a sheet and scrolls to it. The footer shows the page in view, and page thumbnails jump to their position in the same continuous notebook. Previous/next page arrows have been removed.

Each page keeps its own drawings, template and undo history. Only pages near the viewport and an ongoing drawing/pan gesture keep their full-resolution drawing surfaces mounted. Fit modes use the notebook's largest page dimensions so mixed page sizes do not change the zoom as you scroll.

## Smoother tablet ink (0.3.1)

Pen, brush and highlighter outlines use continuous curves. The notebook canvas redraws at the display resolution when fitting or zooming the page, keeping thin ink sharper on high-resolution tablets. Extreme zoom uses a bounded canvas buffer to limit memory use.

For writing adjustments, tap the active Pen or Brush again, or open **Writing settings**. Each tool remembers its own **Smoothing**, width, opacity and round/calligraphy tip. **Stylus writes; fingers pan** is available in the same settings and from the editor footer.

## Saved page templates (0.3)

Open **Page template** from the footer or notebook menu. A live preview and categorized gallery offer 12 patterns: Blank, Rule, Grid, Dot, Hexagonal Grid, Cornell A/B, Legal, Engineering Grid, Music Score, Guitar Tablature and Guitar Score. Paper colour is independent of the interface theme; white, cream, sand, blue, charcoal, black and arbitrary colours are available. Density, line width and automatic/custom line colours are saved per page.

Choose A4, A5, Letter, Legal or Square, in portrait or landscape. These sizes control the canvas, zoom fitting, previews and the physical page dimensions of PDF exports. 100% uses the selected format's logical canvas dimensions (820 px wide for portrait A4). Optional proportional fitting keeps existing ink, text and objects within a new page size.

Apply to the current page or all existing pages; each page has its own undo history. New pages inherit the current page's complete template without its annotations. Changes remain a draft until **Apply template**. Custom backgrounds accept PNG/JPEG/WebP images or the first page of a PDF, with fit/fill options. Existing imported backgrounds can be preserved when applying built-in paper. Template data is included in notebook backups; older backups still load.

## Checks

```powershell
npm run check
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

The tests cover damaged backups, unique IDs, shared-data page history, eraser/lasso geometry, SQLite migration and rollback, idempotent retries, revision conflicts, incremental payloads, browser migration, and DOM integration flows that create/edit notebooks and reload saved content. Rendering and stylus behaviour require a device or browser check in addition to these tests.
