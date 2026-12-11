#!/bin/sh
# Install Underleaf (macOS, Linux):
#
#   curl -fsSL https://underleaf.xyz/install.sh | sh
#
# Downloads the desktop app and the `underleaf` command line from the latest
# GitHub release, checks both against the release's SHA256SUMS, and installs
# them: Underleaf.app in ~/Applications on macOS (so it is in Launchpad and
# Spotlight), the app in ~/.local/share/underleaf with a launcher entry on a
# Linux desktop, and the command line in ~/.underleaf/bin. The app is one
# program with everything built in; it keeps itself up to date.
#
# Environment:
#   UNDERLEAF_VERSION=1.2.3        install this version instead of the latest
#   UNDERLEAF_INSTALL_DIR=<dir>    install the command line here instead of ~/.underleaf/bin
#   UNDERLEAF_NO_MODIFY_PATH=1     do not add the install directory to shell startup files
#   UNDERLEAF_NO_APP=1             do not install the desktop app
#   UNDERLEAF_NO_CLI=1             do not install the command line
#   UNDERLEAF_APP_DIR=<dir>        install the app here instead of ~/Applications (macOS)
#                                  or ~/.local/share/underleaf (Linux)
#   UNDERLEAF_RELEASES_URL=<url>   download from a mirror of the GitHub releases
set -eu

releases="${UNDERLEAF_RELEASES_URL:-https://github.com/underleafapp/underleaf/releases}"
releases="${releases%/}"
install_dir="${UNDERLEAF_INSTALL_DIR:-$HOME/.underleaf/bin}"

say() { printf '%s\n' "$*" >&2; }
fail() { say "error: $*"; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || fail "'$1' is required to install Underleaf."; }

need curl
need tar
need uname

os=$(uname -s)
arch=$(uname -m)
case "$os" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  MINGW* | MSYS* | CYGWIN*) fail "On Windows, run: powershell -c \"irm https://underleaf.xyz/install.ps1 | iex\"" ;;
  *) fail "Underleaf has no build for $os." ;;
esac
case "$arch" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) fail "Underleaf has no build for $os-$arch." ;;
esac
# An x64 shell under Rosetta on Apple silicon still gets the native build.
if [ "$os" = darwin ] && [ "$arch" = x64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = 1 ]; then
  arch=arm64
fi
if [ "$os" = linux ] && { ldd --version 2>&1 || true; } | grep -qi musl; then
  fail "Underleaf needs glibc; musl-based distributions such as Alpine are not supported yet."
fi

if [ -n "${UNDERLEAF_VERSION:-}" ]; then
  version="$UNDERLEAF_VERSION"
else
  # /releases/latest redirects to /releases/tag/v<version>.
  version=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "$releases/latest" | sed -n 's|.*/tag/v\{0,1\}||p') || true
  [ -n "$version" ] || fail "Could not read the latest Underleaf version from $releases."
fi
base="$releases/download/v$version"

tmp=$(mktemp -d 2>/dev/null || mktemp -d -t underleaf)
trap 'rm -rf "$tmp"' EXIT INT TERM

curl -fsSL "$base/SHA256SUMS" -o "$tmp/SHA256SUMS" || fail "Underleaf $version has no release at $releases."

sha256() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1
  elif command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  elif command -v openssl >/dev/null 2>&1; then openssl dgst -sha256 -r "$1" | cut -d' ' -f1
  fi
}

install_mac_app() {
  app_dir="${UNDERLEAF_APP_DIR:-$HOME/Applications}"
  mkdir -p "$app_dir"
  # ditto keeps the app's signature; nothing here sets the quarantine flag, so
  # Gatekeeper lets the ad-hoc signed app open without a warning.
  rm -rf "$app_dir/.Underleaf.app.new"
  ditto "$tmp/app/Underleaf.app" "$app_dir/.Underleaf.app.new"
  rm -rf "$app_dir/Underleaf.app"
  mv "$app_dir/.Underleaf.app.new" "$app_dir/Underleaf.app"
  # Tell Launch Services (Launchpad, Spotlight, Open With) about it now.
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$app_dir/Underleaf.app" >/dev/null 2>&1 || true
  say "Installed Underleaf.app to $app_dir"
}

install_linux_app() {
  app_home="${UNDERLEAF_APP_DIR:-$HOME/.local/share/underleaf}"
  data="${XDG_DATA_HOME:-$HOME/.local/share}"
  mkdir -p "$app_home" "$data/applications" "$data/icons/hicolor/512x512/apps" "$data/mime/packages"
  rm -rf "$app_home/.Underleaf.new" "$app_home/.Underleaf.old"
  cp -R "$tmp/app/Underleaf" "$app_home/.Underleaf.new"
  [ -d "$app_home/Underleaf" ] && mv "$app_home/Underleaf" "$app_home/.Underleaf.old"
  mv "$app_home/.Underleaf.new" "$app_home/Underleaf"
  rm -rf "$app_home/.Underleaf.old"
  cp "$app_home/Underleaf/resources/icon.png" "$data/icons/hicolor/512x512/apps/underleaf.png"
  # The app draws its window with the system's WebKitGTK.
  if ! ldconfig -p 2>/dev/null | grep -q libwebkit2gtk-4.1; then
    say "The Underleaf app needs WebKitGTK 4.1 (Debian and Ubuntu: sudo apt install libwebkit2gtk-4.1-0)."
  fi
  cat > "$data/applications/underleaf.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Underleaf
Comment=Write beautiful documents
Exec="$app_home/Underleaf/underleaf-desktop" %F
Icon=underleaf
Terminal=false
Categories=Office;WordProcessor;
MimeType=application/vnd.underleaf+zip;
StartupWMClass=Underleaf
DESKTOP
  cat > "$data/mime/packages/underleaf.xml" <<'MIME'
<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="application/vnd.underleaf+zip">
    <comment>Underleaf Document</comment>
    <glob pattern="*.uleaf"/>
  </mime-type>
</mime-info>
MIME
  command -v update-mime-database >/dev/null 2>&1 && update-mime-database "$data/mime" >/dev/null 2>&1 || true
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$data/applications" >/dev/null 2>&1 || true
  say "Installed the Underleaf app to $app_home/Underleaf"
}

# Downloads one release asset and checks it against SHA256SUMS; prints nothing, returns 1 on any problem.
fetch() {
  name="$1"; out="$2"
  expected=$(awk -v name="$name" '$2 == name || $2 == "*" name { print $1; exit }' "$tmp/SHA256SUMS")
  [ -n "$expected" ] || return 1
  curl -fL --progress-bar "$base/$name" -o "$out" || return 1
  [ "$(sha256 "$out")" = "$expected" ]
}

app_installed=0
want_app=1
[ "${UNDERLEAF_NO_APP:-0}" = 1 ] && want_app=0
# A Linux machine without a desktop session (a server over SSH) gets the command line only.
if [ "$os" = linux ] && [ -z "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then want_app=0; fi
if [ "$want_app" = 1 ]; then
  say "Downloading the Underleaf app $version ($os-$arch)…"
  if fetch "underleaf-desktop-$os-$arch.tar.gz" "$tmp/app.tgz"; then
    mkdir -p "$tmp/app"
    tar -xzf "$tmp/app.tgz" -C "$tmp/app"
    if [ "$os" = darwin ]; then install_mac_app; else install_linux_app; fi
    app_installed=1
  else
    say "The app download for $os-$arch failed or does not match its checksum."
  fi
fi

cli_installed=0
if [ "${UNDERLEAF_NO_CLI:-0}" != 1 ]; then
  if fetch "underleaf-cli-$os-$arch" "$tmp/underleaf"; then
    mkdir -p "$install_dir"
    # Replace by rename so a running copy keeps working.
    cp "$tmp/underleaf" "$install_dir/.underleaf.new"
    chmod 755 "$install_dir/.underleaf.new"
    mv -f "$install_dir/.underleaf.new" "$install_dir/underleaf"
    say "Installed the underleaf command line to $install_dir/underleaf"
    cli_installed=1
  else
    say "The command line download for $os-$arch failed or does not match its checksum."
  fi
fi
[ "$app_installed" = 1 ] || [ "$cli_installed" = 1 ] || fail "Nothing was installed."

case ":$PATH:" in
  *":$install_dir:"*) on_path=1 ;;
  *) on_path=0 ;;
esac
if [ "$cli_installed" = 1 ] && [ "$on_path" = 0 ] && [ "${UNDERLEAF_NO_MODIFY_PATH:-0}" != 1 ]; then
  line="export PATH=\"$install_dir:\$PATH\""
  for rc in "$HOME/.zshrc" "$HOME/.bashrc" "$HOME/.bash_profile" "$HOME/.profile"; do
    case "$rc" in
      */.zshrc) [ "$(basename "${SHELL:-}")" = zsh ] || [ -f "$rc" ] || continue ;;
      *) [ -f "$rc" ] || continue ;;
    esac
    grep -qsF "$install_dir" "$rc" || printf '\n# Underleaf\n%s\n' "$line" >> "$rc"
  done
  if [ -d "$HOME/.config/fish" ]; then
    mkdir -p "$HOME/.config/fish/conf.d"
    printf 'fish_add_path "%s"\n' "$install_dir" > "$HOME/.config/fish/conf.d/underleaf.fish"
  fi
  say "Added $install_dir to PATH in your shell startup files; open a new terminal to use 'underleaf'."
fi


say ""
if [ "$app_installed" = 1 ]; then
  if [ "$os" = darwin ]; then say "Done. Open Underleaf from Launchpad or Spotlight."
  else say "Done. Open Underleaf from your applications menu."; fi
  say "Connect Claude or Codex from the app's welcome screen, or run: underleaf mcp serve"
else
  say "Done. Try: underleaf --help"
fi
