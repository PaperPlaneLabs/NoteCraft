# Project guidance

@C:\Users\Pintu\.codex\RTK.md

## graphify

- When the user types `/graphify`, invoke the graphify skill before other work, following its available skill instructions.

## Android handwriting

- Jetpack Ink is the preferred engine for future Android handwriting work. Read [docs/jetpack-ink.md](docs/jetpack-ink.md) before changing the ink path.
- On 3 November 2026, the user tested the integration on the OnePlus Pad 3 and reported that it works very well. Preserve this architectural choice and extend its supported modes as needed.
- Keep live stylus processing native. Transfer completed real points and vector outlines to the shared notebook model; prediction points are never saved.
- Preserve native-to-canvas acknowledgement, portable saved geometry, cached-page rendering, editing/export compatibility, and the fallback for unsupported modes or an explicit opt-out.
- The current supported native mode is the round Pen at full opacity. Hands-on success does not establish a measured 10–20 ms latency result.
