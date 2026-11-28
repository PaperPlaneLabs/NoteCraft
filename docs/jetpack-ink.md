# Android handwriting: Jetpack Ink

Status: accepted for future Android handwriting development, 3 November 2026.

## Decision and hands-on result

Use Jetpack Ink as the preferred live handwriting engine on Android. Extend the existing integration when adding Android inking capabilities. The user tested the installed build on the OnePlus Pad 3 (OPD2415, Android 16), reported that it “works very well,” and asked to retain Jetpack Ink for future work.

The current implementation pins AndroidX Ink to 1.1.0-alpha11, following the graphics-memory investigation below. The installed tablet has native ink enabled. The UI label remains **Native ink (experimental)**, and fresh installations remain opt-in. This decision records the preferred architecture; it does not change an existing user's saved setting or claim validation on every device.

## Why this approach

The earlier WebView path already had inexpensive drawing work. During handwriting, the JavaScript paint callback took about 0.4 ms median, while input events were about 20.2 ms old on delivery. Both normal pen events and animation frames arrived approximately every 16.7 ms. Raw browser events arrived only about 0.2 ms earlier than normal events. These measurements pointed to input delivery and presentation as the main opportunity.

Jetpack Ink handles live input and rendering natively, with unbuffered stylus dispatch and motion prediction. Moving individual pen samples through JavaScript would reintroduce the delivery path that motivated this work. Keep the live path native and transfer completed strokes to the shared notebook model.

The perceived improvement has been confirmed by the user's hands-on feedback. No physical pen-to-visible-ink measurement establishes a 10–20 ms result. Simulated event timestamps and CPU callback timings must not be presented as that measurement.

## Implementation map

| Responsibility | Owning source |
| --- | --- |
| Route Android input before WebView dispatch | [MainActivity.kt](../src-tauri/gen/android/app/src/main/java/app/notetaker/tablet/MainActivity.kt) |
| Native overlay, prediction, pen settings, clipping, completed vectors, frame acknowledgement | [InkController.kt](../src-tauri/gen/android/app/src/main/java/app/notetaker/tablet/InkController.kt) |
| Register visible pages and exclusions; receive and acknowledge completed strokes | [native-ink.ts](../src/lib/native-ink.ts) |
| Commit completed strokes and update the cached page canvas | [NotebookCanvas.svelte](../src/lib/NotebookCanvas.svelte) |
| Keep pages mounted while native strokes finish | [NotebookPages.svelte](../src/lib/NotebookPages.svelte) |
| Store real source points and portable vector geometry | [model.ts](../src/lib/model.ts) |
| Normalize outlines and clip geometry for partial erasing | [ink-geometry.ts](../src/lib/ink-geometry.ts) |
| Shared screen/export rendering and selection transforms | [render.ts](../src/lib/render.ts), [selection.ts](../src/lib/selection.ts), [geometry.ts](../src/lib/geometry.ts) |
| Saved opt-in preference and editing actions that wait for handoff | [preferences.svelte.ts](../src/lib/preferences.svelte.ts), [Editor.svelte](../src/lib/Editor.svelte) |

The live surface uses `InProgressStrokesView`. After a stroke finishes, Android sends its real input points and finished outlines. The shared model stores the normalized outline in `Stroke.inkGeometry`. The canvas paints those vectors, then acknowledges the stroke. Android uses `WebView.postVisualStateCallback` before removing its native copy. Preserve this handoff to avoid missing frames or duplicate ink.

Prediction points are temporary and must never enter persistence, undo history, backups, or exports. Keep the native final geometry authoritative for saved appearance; regenerating it from source points with perfect-freehand would change the stroke. Windows and browser views render the portable geometry through the shared canvas code.

Draw-and-hold checks the last real movement time at pen lift. If the user held the tip still for at least 550 ms and the real stroke matches a line, circle or arrow, the shared editor commits a shape. The editor paints the shape before acknowledging the native preview.

## Current scope and settings

| Input or mode | Rendering path |
| --- | --- |
| Stylus, round Pen, full opacity, native ink enabled | Jetpack Ink |
| Brush, highlighter, calligraphy, translucent ink, dimmed paper | Existing canvas fallback |
| Mouse/finger drawing, shapes, eraser, lasso, other tools | Existing editor path; native vector strokes remain editable |
| Reading mode or an open dialog | Native authoring disabled |

The native pen uses its own smoothing and brush shape. The standard Smoothing and Stabilization controls govern the standard path. Native input applies the configured pressure response, contact threshold, color, width, and screen-space alignment offsets. Preserve the screen-space size of offsets across page zoom levels.

Keep toolbar regions excluded and masked, and clip the native surface to the visible page. Finish pending strokes before changing tools, undo/redo, exports, and leaving a notebook. Preserve the cached-page append optimization for ordinary handwriting pages. High frame-rate requests should apply during drawing and be cleared after handoff.

## Validation and future changes

The integration passed 87 frontend tests and 6 Android instrumentation checks on the connected tablet. Coverage includes geometry clipping and holes, transforms, backup validation, saved rendering after reload, real-input-only persistence, cancellation, offsets, rapid strokes, tool routing, native-to-canvas handoff, SQLite persistence, and undo/redo. A closed pen loop retains its empty center. The integration test checks that records outside its simulation notebook remain unchanged.

Tests and fixtures:

- [ink-geometry.test.ts](../src/lib/ink-geometry.test.ts)
- [ink-rendering.test.ts](../src/lib/ink-rendering.test.ts)
- [InkSimulationTest.kt](../src-tauri/gen/android/app/src/androidTest/java/app/notetaker/tablet/InkSimulationTest.kt)
- [InkNotebookTest.kt](../src-tauri/gen/android/app/src/androidTest/java/app/notetaker/tablet/InkNotebookTest.kt)
- [Private debug-only scratch activity](../src-tauri/gen/android/app/src/debug/java/app/notetaker/tablet/InkSimulationActivity.kt)

Run the checks relevant to a change and use the scratch surface or the simulation notebook for generated input. Hands-on feedback validates the writing experience on the tested tablet; palm contact, hardware shortcuts with native ink, other devices, and quantitative latency need their own checks when affected by future work.

### Dots with a resting palm, 3 November 2026

The user reported that dots above letters such as `i` were often missing. A tablet simulation reproduced a routing bug: the native handler accepted only `ACTION_DOWN` with a single pointer. When a palm remained on screen, a new pen contact arrived as `ACTION_POINTER_DOWN` and bypassed native authoring.

Accept both contact actions, identify the stylus using the action index and stable pointer ID, and use that pointer's position and pressure for hit testing. Convert its contact/lift to a single-pointer down/up event before passing it to Jetpack Ink. A palm lift must not finish or cancel the pen stroke. This changes contact routing without adding a timer or changing the brush, smoothing, or native rendering path.

The missing-dot regression failed before the fix and passed afterward. All 9 scratch instrumentation checks passed on the OnePlus Pad 3, including repeated zero-pressure stationary dots with a resting palm, pointer reordering, cancelled palm/pen lifts, and the existing handoff checks. All 6 targeted shared rendering tests passed, including a tiny single-point dot retaining its pixels after handoff and reload; the Svelte/TypeScript check also passed. Physical confirmation of the reported dot problem remains a separate check.

### Legible stationary dots

The user's follow-up clarified that stationary taps were captured but extremely small. At pen width 1, the stock pen's completed tap outline measured about 0.55 by 0.75 page units. The native completion handler now gives stationary contacts a round outline with a minimum diameter of 2 page units or the configured nib width, whichever is larger. It also encloses the original outline, so a larger pressure-generated footprint is preserved.

A contact counts as stationary only if every real input stays within 0.5 page units of its initial point. This tolerates tiny sensor jitter without rounding ordinary moving strokes. Android sends the adjusted final outline through the existing canvas acknowledgement path. Real source points stay intact, prediction points are excluded, and saved vectors determine editing/export/reload appearance. No timer or artificial pen movement is added.

All 10 scratch instrumentation checks passed on the OnePlus Pad 3 after this adjustment. The stationary-dot and jitter checks go through the scratch activity's dispatch path and verify minimum dimensions, thicker nibs, unchanged real-point counts, and the thin profile of moving strokes. All 7 targeted rendering tests passed, including both new round dots and previously saved tiny dots retaining their pixels after reload. The user confirmed that the size fix works, then reported an approximately 200 ms delay before the dot enlarged.

### Show the enlarged dot before handoff

The first size fix computed the enlarged outline only in the completed-stroke callback. Its visible size update therefore depended on asynchronous Ink completion and canvas painting. There is no intentional 200 ms timer; the pinned Ink source defaults its handoff debounce to zero. The user's approximate delay is hands-on feedback, not a measured timing breakdown.

The current handler tracks stationary contact from real native events, including historical samples. On pen lift, it stages the full-size dot in a native preview view in that same UI dispatch, without waiting for the completed-stroke callback or JavaScript. The preview uses the same page transform, clipping, toolbar mask, color, and minimum diameter as the final outline. It remains until `WebView.postVisualStateCallback` acknowledges the saved canvas frame, then is removed alongside the original Jetpack stroke. Cancellation and layer teardown remove its preview too. The moving-stroke brush stays unchanged.

All 11 scratch instrumentation checks passed with this change. A regression test deliberately blocks canvas painting, verifies the preview is already staged during pen-up dispatch, checks screenshot pixels for the full-size native dot with scaling/alignment offsets, and confirms removal only after acknowledgement. The screenshot was also visually inspected. This verifies independence from handoff; physical latency and hands-on responsiveness still require their own observations.

Keep the shared fallback for unsupported modes and an explicit opt-out. Prefer extending Jetpack Ink support over replacing the native live path with per-sample WebView rendering. When upgrading Ink or changing brushes, verify completed geometry, handoff, editing, exports, and physical writing feel again.

### Graphics-memory exhaustion during scrolling and zooming, 5 November 2026

The OnePlus Pad 3 recorded repeated low-memory WebView renderer exits followed by termination of NoteCraft. Historical app RSS reached 2.2 GB and 6.7 GB. A live handwriting session reproduced the growth: graphics memory rose from about 590 MiB to over 6 GiB, while the Java heap, native heap, JavaScript heap, and canvas count stayed comparatively small. Memory continued rising while the native pen-packet count was unchanged, and SurfaceFlinger listed hundreds of `CanvasInProgressStrokesRenderHelperV33` surfaces for two visible page layers. This implicates native rendering-resource cleanup during page-surface changes; ordinary isolated strokes alone did not reproduce it.

Upgrade the four direct Ink modules together to **1.1.0-alpha11**. Google's [Ink release notes](https://developer.android.com/jetpack/androidx/releases/ink#1.1.0-alpha06) document the `InProgressStrokesView` memory cleanup fix introduced in 1.1.0-alpha06. This uses a prerelease dependency because the latest stable release remains 1.0.0. Keep the existing explicit V1 stock brushes, real-point/vector storage, native authoring, and canvas acknowledgement path.

The new `viewportResizeReleasesGraphicsMemory` scratch regression primes the renderer with a completed stroke, changes the clipped viewport 100 times, bounds retained memory growth, and verifies that another stroke can complete and hand off afterward. On the library-updated tablet build, all 12 scratch checks passed and graphics memory stayed around 110 MiB during this test. The 12 targeted shared geometry/rendering tests and the Svelte/TypeScript check passed. The real notebook instrumentation check also passed, including persistence, undo/redo, and records outside its simulation notebook remaining unchanged.

The user then confirmed that the updated build stayed open, while reporting lag during scrolling and zooming. During that hands-on session, sampled graphics memory stayed around 220–310 MiB and completed strokes handed off without the previous backlog. The native overlay now retains WebView-sized buffers and masks the area outside the visible page instead of resizing its `SurfaceView` for every scroll/zoom clip change. Layout parameters update only when the window dimensions or origin actually change. Page transforms, toolbar exclusions, native dot previews, and acknowledgement remain in place. The resize regression additionally checks that buffer dimensions remain fixed during all 100 clip changes. All 12 scratch checks and the real notebook check passed again with this optimization. The user confirmed smooth scrolling afterward, while reporting remaining zoom choppiness.

For zoom, retain the current canvas bitmap during continuous scale changes and refresh its resolution after 120 ms without a zoom update. CSS page dimensions and native page transforms still follow the gesture immediately; saved geometry and input coordinates remain in page units. Coalesce gesture zoom requests to one per animation frame, and apply pinch translation through the same anchored zoom operation. Previously, a separate pan scroll could be cancelled by the pending zoom-anchor adjustment. New regressions cover deferred bitmap allocation and combined pinch movement; all 91 frontend tests passed. An on-tablet check recorded no canvas bitmap resizing during 100 continuous wheel-zoom updates, followed by one resolution refresh per visible page after each settled gesture. The real notebook save/undo check passed again. After installing this final build, the user confirmed that pinch zoom was smooth and stayed under the fingers. These checks and hands-on feedback do not establish measured pen latency.

Investigation logs, memory samples, and database backups are local ignored artifacts under `artifacts/crash-2026-11-05/`. The installable build is `artifacts/Notetaker-ink-memory-fix-debug.apk`.
