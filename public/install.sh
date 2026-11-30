#!/bin/sh
# Install the Underleaf CLI (macOS, Linux):
#
#   curl -fsSL https://underleaf.xyz/install.sh | sh
#
# Downloads the self-contained executable for this machine from the npm
# registry, checks it against the registry's sha512 checksum, installs it to
# ~/.underleaf/bin, and connects Claude / Codex (`underleaf setup`). It
# also installs the desktop app (a GitHub release asset, checked against the
# release's SHA256SUMS): Underleaf.app in ~/Applications on macOS, so it is in
# Launchpad and Spotlight; on a Linux desktop the app in
# ~/.local/share/underleaf with a launcher entry. The app runs the installed
# CLI as its engine and keeps itself and the CLI up to date.
#
# Environment:
#   UNDERLEAF_VERSION=1.2.3        install this version instead of the latest
#   UNDERLEAF_INSTALL_DIR=<dir>    install here instead of ~/.underleaf/bin
#   UNDERLEAF_NO_MODIFY_PATH=1     do not add the install directory to shell startup files
#   UNDERLEAF_NO_SETUP=1           do not run `underleaf setup` afterwards
#   UNDERLEAF_NO_APP=1             do not install the desktop app
#   UNDERLEAF_APP_DIR=<dir>        install the app here instead of ~/Applications (macOS)
#                                  or ~/.local/share/underleaf (Linux)
#   UNDERLEAF_RELEASES_URL=<url>   download the app from a mirror of the GitHub releases
#   UNDERLEAF_TOOLS=core           connect agents to the smaller core MCP tool set
#   UNDERLEAF_NPM_REGISTRY=<url>   use an npm registry mirror
set -eu

registry="${UNDERLEAF_NPM_REGISTRY:-https://registry.npmjs.org}"
registry="${registry%/}"
releases="${UNDERLEAF_RELEASES_URL:-https://github.com/underleafapp/underleaf/releases/download}"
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
package="underleaf-$os-$arch"

json_field() {
  # Registry documents are single-line JSON; pull out one top-level string field.
  sed -n "s/.*\"$1\":\"\\([^\"]*\\)\".*/\\1/p" | head -n 1
}

if [ -n "${UNDERLEAF_VERSION:-}" ]; then
  version="$UNDERLEAF_VERSION"
else
  # This platform's own latest: it can be downloaded even while npm is still processing a newer release.
  version=$(curl -fsSL "$registry/$package/latest" | json_field version) || true
  [ -n "$version" ] || fail "Could not read the latest Underleaf version from $registry."
fi

manifest=$(curl -fsSL "$registry/$package/$version") || fail "$package@$version is not on $registry."
tarball=$(printf '%s' "$manifest" | json_field tarball)
integrity=$(printf '%s' "$manifest" | json_field integrity)
shasum1=$(printf '%s' "$manifest" | json_field shasum)
[ -n "$tarball" ] || fail "The registry has no download for $package@$version."

tmp=$(mktemp -d 2>/dev/null || mktemp -d -t underleaf)
trap 'rm -rf "$tmp"' EXIT INT TERM

say "Downloading Underleaf $version ($os-$arch)…"
# A fresh release can sit behind a cached 404 for a few minutes; the checksum below still applies to the retry.
curl -fL --progress-bar "$tarball" -o "$tmp/package.tgz" \
  || curl -fL --progress-bar "$tarball?t=$(date +%s)" -o "$tmp/package.tgz" \
  || fail "The download failed."

if [ -n "$integrity" ] && command -v openssl >/dev/null 2>&1; then
  actual="sha512-$(openssl dgst -sha512 -binary "$tmp/package.tgz" | openssl base64 -A)"
  [ "$actual" = "$integrity" ] || fail "The download does not match the registry's sha512 checksum."
elif [ -n "$shasum1" ] && command -v shasum >/dev/null 2>&1; then
  actual=$(shasum -a 1 "$tmp/package.tgz" | cut -d' ' -f1)
  [ "$actual" = "$shasum1" ] || fail "The download does not match the registry's checksum."
elif [ -n "$shasum1" ] && command -v sha1sum >/dev/null 2>&1; then
  actual=$(sha1sum "$tmp/package.tgz" | cut -d' ' -f1)
  [ "$actual" = "$shasum1" ] || fail "The download does not match the registry's checksum."
else
  fail "Install openssl or shasum so the download can be verified."
fi

tar -xzf "$tmp/package.tgz" -C "$tmp" package/bin/underleaf || fail "The package does not contain the Underleaf executable."
mkdir -p "$install_dir"
# Replace by rename so a running copy keeps working.
cp "$tmp/package/bin/underleaf" "$install_dir/.underleaf.new"
chmod 755 "$install_dir/.underleaf.new"
mv -f "$install_dir/.underleaf.new" "$install_dir/underleaf"
installed=$("$install_dir/underleaf" --version 2>/dev/null) || fail "The installed executable does not run on this machine."
say "Installed Underleaf $installed to $install_dir/underleaf"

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
  # Distributions that restrict unprivileged user namespaces (Ubuntu 24.04 and
  # later) stop Chromium's sandbox from starting without a setuid helper, which
  # a per-user install cannot have; the app only shows its own local editor.
  flags=""
  if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = 1 ]; then flags=" --no-sandbox"; fi
  cat > "$data/applications/underleaf.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Underleaf
Comment=Write beautiful documents
Exec="$app_home/Underleaf/underleaf-desktop"$flags %F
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

app_installed=0
want_app=1
[ "${UNDERLEAF_NO_APP:-0}" = 1 ] && want_app=0
# A Linux machine without a desktop session (a server over SSH) gets the CLI only.
if [ "$os" = linux ] && [ -z "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then want_app=0; fi
if [ "$want_app" = 1 ]; then
  asset="underleaf-desktop-$os-$arch.tar.gz"
  expected=""
  if curl -fsSL "$releases/cli-v$version/SHA256SUMS" -o "$tmp/SHA256SUMS" 2>/dev/null; then
    expected=$(awk -v name="$asset" '$2 == name || $2 == "*" name { print $1; exit }' "$tmp/SHA256SUMS")
  fi
  if [ -z "$expected" ]; then
    say "Underleaf $version has no desktop app for $os-$arch; installed the CLI only."
  else
    say "Downloading the Underleaf app…"
    if ! curl -fL --progress-bar "$releases/cli-v$version/$asset" -o "$tmp/app.tgz"; then
      say "The app download failed; installed the CLI only."
    elif [ "$(sha256 "$tmp/app.tgz")" != "$expected" ]; then
      say "The app download does not match its checksum; installed the CLI only."
    else
      mkdir -p "$tmp/app"
      tar -xzf "$tmp/app.tgz" -C "$tmp/app"
      if [ "$os" = darwin ]; then install_mac_app; else install_linux_app; fi
      app_installed=1
    fi
  fi
fi

case ":$PATH:" in
  *":$install_dir:"*) on_path=1 ;;
  *) on_path=0 ;;
esac
if [ "$on_path" = 0 ] && [ "${UNDERLEAF_NO_MODIFY_PATH:-0}" != 1 ]; then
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

if [ "${UNDERLEAF_NO_SETUP:-0}" != 1 ]; then
  say "Connecting your AI agents…"
  if [ "${UNDERLEAF_TOOLS:-}" = core ]; then set -- --tools core; else set --; fi
  "$install_dir/underleaf" setup "$@" || say "'underleaf setup' did not finish; run it again later."
fi

say ""
if [ "$app_installed" = 1 ]; then
  if [ "$os" = darwin ]; then say "Done. Open Underleaf from Launchpad or Spotlight, or try: underleaf --help"
  else say "Done. Open Underleaf from your applications menu, or try: underleaf --help"; fi
else
  say "Done. Try: underleaf --help"
fi
