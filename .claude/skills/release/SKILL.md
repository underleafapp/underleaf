---
name: release
description: How Underleaf's desktop app (Electron) and CLI are built, packed, released and installed (build:desktop, version tags, release workflow, install scripts, updater, command-line link, macOS signing). Use when building the app, cutting a release, or touching install/update code.
---

# Building and releasing Underleaf

## Architecture & layout

- **Desktop app**: Electron (`apps/desktop`) ships Chromium, `dist`, and the Rust engine (`underleaf-mcp`) beside the executable.
- **Release layout** (matches the old Tauri app so earlier installs update cleanly):
  - macOS: `Underleaf.app/Contents/MacOS/Underleaf`
  - Linux: `Underleaf/underleaf-desktop`
  - Windows: `Underleaf/Underleaf.exe`
  - `underleaf-mcp` sits beside the executable.
- **CLI link**: one binary (`underleaf-mcp`). Settings > General > Command line links `~/.underleaf/bin/underleaf` to it and adds that folder to `PATH` (copied on Windows). The install script links it when installing the app, and on startup `apps/desktop/src/command-line.ts` re-points any existing link at itself. Standalone `underleaf-cli-*` is only for headless installs.
- **Updates**: `apps/desktop/src/updater.ts` polls GitHub Releases every 6 hours, stages the update, and swaps on quit (`UNDERLEAF_NO_AUTO_UPDATE=1` disables it). Install scripts (`public/install.sh`, `public/install.ps1`) also read the latest release. There is no npm package.
- **macOS signing**: ad-hoc signed only (not notarized). Only browsers/mail set the Gatekeeper quarantine flag, so ship via `curl` install scripts and the in-app updater.

## Build locally

1. Run `bun run build:desktop` (`bun scripts/build-desktop-app.ts`).
2. Confirm it produces `underleaf-desktop-<os>-<cpu>.tar.gz` (`.zip` on Windows) containing the layout above.

## Cut a release

1. Ensure CI checks pass on the target commit.
2. Push tag `vX.Y.Z` (or dispatch `.github/workflows/release.yml` with `dry_run: false`).
3. Confirm `.github/workflows/release.yml` completes build, smoke test, and publish with:
   - `underleaf-desktop-*`
   - `underleaf-cli-<os>-<cpu>[.exe]`
   - `SHA256SUMS`
