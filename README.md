<div align="center">
  <img src="public/icon.svg" alt="" width="72" height="72">
  <h1>NoteCraft</h1>
  <p><strong>An offline handwriting notebook for Android tablets</strong></p>
  <p>Write with a stylus, annotate PDFs, and keep your notebooks on your device.</p>
  <p>
    <a href="https://paperplanelabs.github.io/NoteCraft/"><strong>Try in your browser</strong></a>
    · <a href="#install-on-android"><strong>Download for Android</strong></a>
    · <a href="#features">Features</a>
    · <a href="#run-from-source">Run from source</a>
  </p>
</div>

![NoteCraft editor with a handwritten botany page, floating pen controls, and page thumbnails](docs/images/editor.webp)

## Install on Android

**[Download the latest ARM64 APK](https://github.com/PaperPlaneLabs/NoteCraft/releases/latest/download/NoteCraft-android-arm64.apk)** for Android 7.0 or later. Open the downloaded APK on your tablet to install it. [Release notes and earlier versions](https://github.com/PaperPlaneLabs/NoteCraft/releases)

> [!IMPORTANT]
> Export your notebooks from **Settings & backup** before replacing an existing build. Release APKs use temporary signing keys, so Android may require you to uninstall the previous build before installing another.

## Features

| Feature | What you can do |
| --- | --- |
| **Write and sketch** | Pressure-sensitive pen, brush and highlighter, with stylus calibration, shape snapping, and lasso editing. |
| **Organize notebooks** | Folders, favorites, page sections and bookmarks. Reopen a notebook at the page and zoom where you left it. |
| **Make the page yours** | 12 paper patterns, including Cornell notes and music staff, with page sizes, colours, and custom backgrounds. |
| **Mark up PDFs** | Open a PDF in NoteCraft, annotate it, and search embedded text. Export a notebook as PDF or a page as PNG. |
| **Work offline** | Automatic saves, editable notebook backups, and light, dark, and system themes. |

### Native ink on Android

Enable **Writing settings → Stylus → Native ink (experimental)** to try Jetpack Ink with the round Pen at full opacity. The integration was tested on a OnePlus Pad 3. See the [Jetpack Ink architecture and device notes](docs/jetpack-ink.md).

<details>
<summary>See the notebook library</summary>

![NoteCraft library showing sample notebooks, folders, favorites, and search](docs/images/library.webp)

</details>

## Run from source

NoteCraft uses **Tauri 2, Svelte 5, TypeScript, and Vite**. The same interface is available in the browser preview and the Windows app.

### Browser preview

Install Node.js 24 to match the APK workflow.

```bash
npm ci
npm run dev
```

Open [localhost:1420](http://localhost:1420). Try the built-in sample notebooks or create your own. The browser preview keeps its library in IndexedDB. The native apps use SQLite. Use an editable backup to move notebooks between them.

### Native builds

| Platform | Prerequisites | Commands |
| --- | --- | --- |
| **Android** | [Tauri Android setup](https://v2.tauri.app/start/prerequisites/#android), SDK 36, NDK `29.0.13846066`, and the Rust `aarch64-linux-android` target | `npm run android:dev` or `npm run android:build` |
| **Windows** | Rust, MSVC Build Tools, and WebView2 | `npm run desktop:dev` or `npm run tauri -- build` |

For an installable local Android debug APK, run `npm run tauri -- android build --debug --apk --target aarch64`. Gradle writes APKs under `src-tauri/gen/android/app/build/outputs/apk/`. The [GitHub APK workflow](.github/workflows/android-release.yml) runs when a release is published.

### Checks

```bash
npm run check
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

## Documentation

- [Tablet guide](docs/tablet-guide.md) for tool settings, page templates, PDF limits, and storage.
- [Jetpack Ink](docs/jetpack-ink.md) for the Android handwriting path and test notes.
- [Glitter ink](docs/glitter.md) and [stroke recolouring](docs/recolor.md).
- [Tablet design references](docs/design-reference.md).

## License

NoteCraft is licensed under the [Apache License, Version 2.0](LICENSE).
