# Notetaker

An Android tablet first handwriting app built with **Tauri 2, Svelte 5, TypeScript, and Vite**. Windows uses the same interface. The editor follows Notewise's paper and toolbar layout, with original branding and editable sample notes. See [the design references](docs/design-reference.md).

## Run the preview

```powershell
npm install
npm run dev
```

Open `http://localhost:1420`. The browser preview stores notes in IndexedDB. The Tauri app stores notes in its private application data directory using atomic file replacement, and keeps the previous saved library as `library.backup.json`. Browser and native app libraries are separate; Settings can export and import a backup between them.

## Android tablet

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

## Tablet toolbar update (0.2)

The toolbar now uses floating capsules inspired by the supplied Notewise reference. On smaller tablets, swipe the tool row to reach every tool. Undo and redo stay visible. The toolbar can collapse or move to the bottom through **Tools & appearance**.

- Brush and calligraphy pen tips, a fading laser pointer, more shapes, fill, opacity, smoothing, and separate remembered colours and widths for each drawing tool.
- Partial ink erasing, whole-stroke erasing, highlighter-only erasing, and an option to erase all object types.
- Images placed on the page, editable sticky notes and tables, eight vector stickers, and study tape. Tape hides content; tap it with Pan or Reading mode to reveal it.
- Lasso selects ink, text and objects. Drag to move, resize with − / +, duplicate, cut, copy, paste, or delete. The notebook clipboard keeps the last ten selections until the editor closes.
- Notebook search finds typed text, sticky-note text and table cells. Reading mode uses the stylus and fingers to pan without drawing.
- Light, dark and system themes, with optional paper dimming. Preferences persist on the device. Paper dimming affects viewing only; the saved/exported colours stay intact.
- Zoom menu with **Fit page to screen**, **Fit width**, 50%, **80%**, 100%, 125%, 150%, 200%, a slider, and custom values from 20–400%. 100% means the logical 820 px page width. Fit modes recalculate on tablet rotation and sidebar changes; manual zoom stays fixed.

Old notebook backups remain compatible. New objects are editable in backups and included in PNG/PDF exports. The current version still lacks OCR, searchable imported PDF text, native low-latency ink/palm rejection, audio recording, cloud sync, advanced object rotation/cropping, and full Notewise parity.

PDF import accepts up to 50 pages and 30 MB. Images are capped at 20 MB. Imported PDF pages become raster backgrounds; PDF export flattens page content. Notetaker backups preserve editable stroke data and text. Search covers titles and typed text. The physical tablet ink experience still needs hardware testing.

## Checks

```powershell
npm run check
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

The tests cover damaged backups, unique IDs, page history, eraser/lasso geometry, native save replacement/backup behaviour, and a DOM integration flow that creates a notebook, adds page text, undoes/redoes, and reloads saved content. Rendering and stylus behaviour require a device or browser check in addition to these tests.
