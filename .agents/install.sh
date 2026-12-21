#!/usr/bin/env bash
set -euo pipefail

# Pinned in package.json ("packageManager": "bun@1.4.4"). Earlier Bun versions
# resolve node_modules differently and fail the Vite build on TanStack Router splits.
BUN_VERSION="1.4.4"
BUN_DIR="$HOME/.bun"
BUN_BIN="$BUN_DIR/bin"
BUN_PATH_EXPORT='export PATH="$HOME/.bun/bin:$PATH"'

persist_bun_path() {
  mkdir -p "$HOME"
  touch "$HOME/.bashrc"
  sed -i '/case \$- in/,/esac/d' "$HOME/.bashrc" 2>/dev/null || true
  grep -qxF "$BUN_PATH_EXPORT" "$HOME/.bashrc" || echo "$BUN_PATH_EXPORT" >> "$HOME/.bashrc"
}

if ! command -v bun >/dev/null 2>&1 || [ "$(bun --version)" != "$BUN_VERSION" ]; then
  if [ -x "$BUN_BIN/bun" ] && [ "$("$BUN_BIN/bun" --version)" = "$BUN_VERSION" ]; then
    export PATH="$BUN_BIN:$PATH"
  else
    curl -fsSL https://bun.sh/install | BUN_INSTALL="$BUN_DIR" bash -s "bun-v${BUN_VERSION}"
    export PATH="$BUN_BIN:$PATH"
  fi
  persist_bun_path
fi

# Required by `bun run build:wasm`, `bun run build`, and the Markdown paste tests.
if command -v rustup >/dev/null 2>&1; then
  if ! rustup target list --installed | grep -qx 'wasm32-unknown-unknown'; then
    rustup target add wasm32-unknown-unknown
  fi
fi

# Linux dependencies used by headless desktop/e2e runs and PDF export checks.
if [ "$(uname -s)" = "Linux" ] && command -v apt-get >/dev/null 2>&1; then
  missing_pkgs=()
  command -v xvfb-run >/dev/null 2>&1 || missing_pkgs+=(xvfb)
  command -v pdftoppm >/dev/null 2>&1 || missing_pkgs+=(poppler-utils)
  if [ "${#missing_pkgs[@]}" -gt 0 ]; then
    if [ "$(id -u)" -eq 0 ]; then
      DEBIAN_FRONTEND=noninteractive apt-get update -qq
      DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${missing_pkgs[@]}"
    elif command -v sudo >/dev/null 2>&1; then
      sudo DEBIAN_FRONTEND=noninteractive apt-get update -qq
      sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${missing_pkgs[@]}"
    fi
  fi
fi

bun install --frozen-lockfile

if command -v cargo >/dev/null 2>&1 && command -v rustup >/dev/null 2>&1; then
  if rustup target list --installed | grep -qx 'wasm32-unknown-unknown'; then
    bun run build:wasm
  fi
fi
