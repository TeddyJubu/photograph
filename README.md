# Photograph

Photograph is a local macOS photo viewer and the first stage of the editor
[build plan](plan.md). The original editor is still available at the repository
root. Vite uses `src/index.html` instead, so the legacy editor and its decoder
remain the reference for the engine port.

## Run

Use macOS 13.3+, Xcode Command Line Tools, Rust stable, Node.js 24 and pnpm
(version pinned in `package.json`).

```sh
pnpm install --frozen-lockfile
pnpm tauri dev
```

`pnpm dev` runs the browser version without the native picker and Finder
integration. `pnpm tauri build` creates a local app at
`src-tauri/target/release/bundle/macos/Photograph.app`. Distribution signing
and notarization are not configured.

Open a sample, drop photos into the window, paste, or use Command-O.
Left/right arrows step through a selection, D toggles the darkroom mat,
and Escape returns home. Files are read on demand. Nothing is saved or uploaded.

The UI uses [UI SDK for React](https://ui-sdk.dev/docs/react/components).
The native [dialog](https://v2.tauri.app/plugin/dialog/) and
[file system](https://v2.tauri.app/plugin/file-system/) plugins handle local reads.
Vite stages the bundled FlashRaw worker and SIMD binary from `lib/flashraw`
into `public/lib/flashraw` automatically. The viewer uses the legacy RGBA8
display path; linear-light processing and editing await the engine port.

## Verify

```sh
pnpm test
pnpm exec playwright install webkit
pnpm test:webkit
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
```

The WebKit tests run against the production frontend. `tests/fixtures/ramp.dng`
is a synthetic 192 x 128 uncompressed RGGB brightness ramp, not a camera photo.
For the native checks, launch the packaged app offline, switch both themes,
and open full-size camera RAWs with Finder drop and Command-O. Check cold launch
time and memory across repeated opens before marking Phase 1 complete.
