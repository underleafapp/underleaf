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

# Output. Everything goes to stderr. On a terminal it is drawn in color with
# a live progress bar; piped, logged or with NO_COLOR / TERM=dumb it falls
# back to plain lines, and without a UTF-8 locale to plain ASCII.
tty=0; color=0; utf8=0
if [ -t 2 ] && [ "${TERM:-dumb}" != dumb ]; then
  tty=1
  [ -z "${NO_COLOR:-}" ] && color=1
fi
case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in *[Uu][Tt][Ff]-8* | *[Uu][Tt][Ff]8*) utf8=1 ;; esac
esc=$(printf '\033')
if [ "$color" = 1 ]; then
  bold="${esc}[1m"; dim="${esc}[2m"; reset="${esc}[0m"
  red="${esc}[31m"; green="${esc}[32m"; yellow="${esc}[33m"
  # The app's accent, oklch(0.64 0.19 45).
  case "${COLORTERM:-}" in
    truecolor | 24bit) accent="${esc}[38;2;229;91;0m" ;;
    *) case "${TERM:-}" in *256color*) accent="${esc}[38;5;202m" ;; *) accent="${esc}[33m" ;; esac ;;
  esac
else
  bold=; dim=; reset=; red=; green=; yellow=; accent=
fi
if [ "$utf8" = 1 ]; then
  g_ok='✓'; g_fail='✗'; g_warn='!'; g_leaf='❧'; g_dot='·'; g_full='━'; g_empty='─'; g_ell='…'
else
  g_ok='+'; g_fail='x'; g_warn='!'; g_leaf='*'; g_dot='-'; g_full='#'; g_empty='-'; g_ell='...'
fi
cols=$( { stty size </dev/tty | cut -d' ' -f2; } 2>/dev/null || true)
case "$cols" in '' | *[!0-9]*) cols=$(tput cols 2>/dev/null || echo 80) ;; esac
case "$cols" in '' | 0 | *[!0-9]*) cols=80 ;; esac

live=0      # 1 while a spinner or progress line is on screen
bg_pid=     # the background job a spinner is watching
clear_line() { if [ "$live" = 1 ]; then printf '\r%s[2K' "$esc" >&2; live=0; fi; }
say() { clear_line; printf '%s\n' "$*" >&2; }
# A finished step: a check, a short label padded to one column, and a dim detail.
ok() { clear_line; printf '  %s%s%s %-14s %s%s%s\n' "$green" "$g_ok" "$reset" "$1" "$dim" "${2:-}" "$reset" >&2; }
warn() { clear_line; printf '  %s%s%s %s\n' "$yellow" "$g_warn" "$reset" "$*" >&2; }
fail() { clear_line; printf '  %s%s %s%s\n\n' "$red" "$g_fail" "$*" "$reset" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || fail "'$1' is required to install Underleaf."; }
# $HOME/x is shown as ~/x.
# shellcheck disable=SC2088 # a literal ~ for display
tilde() { case "$1" in "$HOME"/*) printf '~/%s' "${1#"$HOME"/}" ;; *) printf '%s' "$1" ;; esac; }
nap() { sleep 0.08 2>/dev/null || sleep 1; }

frame=0
# Called in $(...), so the caller advances $frame.
spin_glyph() {
  if [ "$utf8" = 1 ]; then
    case $(( frame % 10 )) in 0) s='⠋' ;; 1) s='⠙' ;; 2) s='⠹' ;; 3) s='⠸' ;; 4) s='⠼' ;; 5) s='⠴' ;; 6) s='⠦' ;; 7) s='⠧' ;; 8) s='⠇' ;; *) s='⠏' ;; esac
  else
    # shellcheck disable=SC1003 # a lone backslash
    case $(( frame % 4 )) in 0) s='|' ;; 1) s='/' ;; 2) s='-' ;; *) s='\' ;; esac
  fi
  printf '%s%s%s' "$accent" "$s" "$reset"
}

# Runs a command in the background with a spinner, the step's label and what it
# is doing (dim); returns its status.
run_step() {
  label="$1"; doing="$2"; shift 2
  if [ "$tty" = 0 ]; then "$@"; return; fi
  "$@" 2>/dev/null &
  bg_pid=$!
  while kill -0 "$bg_pid" 2>/dev/null; do
    frame=$(( (frame + 1) % 20 ))
    printf '\r%s[2K  %s %-14s %s%s%s%s' "$esc" "$(spin_glyph)" "$label" "$dim" "$doing" "$g_ell" "$reset" >&2
    live=1
    nap
  done
  rc=0; wait "$bg_pid" || rc=$?
  bg_pid=
  return "$rc"
}

# 61400000 -> 61.4 MB
human() {
  b="$1"
  if [ "$b" -ge 1000000 ]; then t=$(( (b + 50000) / 100000 )); printf '%s.%s MB' $(( t / 10 )) $(( t % 10 ))
  else printf '%s KB' $(( (b + 500) / 1000 )); fi
}

# Downloads a URL to a file. On a terminal it draws a progress bar from the
# size curl has written so far and the Content-Length of the last response.
# Sets fetched_bytes.
download() {
  url="$1"; out="$2"; label="$3"
  fetched_bytes=0
  if [ "$tty" = 0 ]; then
    curl -fsSL "$url" -o "$out" || return 1
    fetched_bytes=$(wc -c <"$out" | tr -d ' ')
    return 0
  fi
  : >"$tmp/headers"
  curl -fsSL -D "$tmp/headers" "$url" -o "$out" 2>/dev/null &
  bg_pid=$!
  total=0
  # Room for "  ⠋ App            " before the bar and " 100%  141.8 MB of 141.8 MB" after it.
  width=$(( cols - 48 )); [ "$width" -gt 24 ] && width=24
  while kill -0 "$bg_pid" 2>/dev/null; do
    got=$( { wc -c <"$out" | tr -d ' '; } 2>/dev/null) || got=0
    [ -n "$got" ] || got=0
    # The body starts after the final response's headers, so its length is known.
    if [ "$total" = 0 ] && [ "$got" -gt 0 ]; then
      total=$(tr -d '\r' <"$tmp/headers" | awk 'tolower($1) == "content-length:" { n = $2 } END { print n + 0 }')
    fi
    frame=$(( (frame + 1) % 20 ))
    line="  $(spin_glyph) $(printf '%-14s' "$label")"
    if [ "$total" -gt 0 ]; then
      pct=$(( got * 100 / total )); [ "$pct" -gt 100 ] && pct=100
      if [ "$width" -ge 10 ]; then
        filled=$(( pct * width / 100 ))
        full=; empty=; i=0
        while [ "$i" -lt "$width" ]; do
          if [ "$i" -lt "$filled" ]; then full="$full$g_full"; else empty="$empty$g_empty"; fi
          i=$(( i + 1 ))
        done
        line="$line $accent$full$reset$dim$empty$reset"
      fi
      line="$line $(printf '%3s' "$pct")%  $dim$(human "$got") of $(human "$total")$reset"
    else
      line="$line $dim$(human "$got")$reset"
    fi
    printf '\r%s[2K%s' "$esc" "$line" >&2
    live=1
    nap
  done
  rc=0; wait "$bg_pid" || rc=$?
  bg_pid=
  [ "$rc" = 0 ] || return 1
  fetched_bytes=$(wc -c <"$out" | tr -d ' ')
}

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

tmp=$(mktemp -d 2>/dev/null || mktemp -d -t underleaf)
cleanup() {
  [ -n "$bg_pid" ] && kill "$bg_pid" 2>/dev/null
  clear_line
  [ "$tty" = 1 ] && printf '%s[?25h' "$esc" >&2
  rm -rf "$tmp"
}
trap cleanup EXIT
trap 'cleanup; trap - EXIT; printf "\n" >&2; exit 130' INT TERM
[ "$tty" = 1 ] && printf '%s[?25l' "$esc" >&2

case "$os-$arch" in
  darwin-arm64) platform="macOS on Apple silicon" ;;
  darwin-x64) platform="macOS on Intel" ;;
  linux-arm64) platform="Linux on ARM" ;;
  *) platform="Linux on x64" ;;
esac

say ""

if [ -n "${UNDERLEAF_VERSION:-}" ]; then
  version="${UNDERLEAF_VERSION#v}"
else
  # /releases/latest redirects to /releases/tag/v<version>.
  run_step "Underleaf" "Finding the latest version" \
    curl -fsSLI -o "$tmp/latest" -w '%{url_effective}' "$releases/latest" >"$tmp/latest-url" || true
  version=$(sed -n 's|.*/tag/v\{0,1\}||p' "$tmp/latest-url" 2>/dev/null) || true
  [ -n "$version" ] || fail "Could not read the latest Underleaf version from $releases."
fi
base="$releases/download/v$version"

run_step "Underleaf" "Finding the latest version" curl -fsSL "$base/SHA256SUMS" -o "$tmp/SHA256SUMS" \
  || fail "Underleaf $version has no release at $releases."
# The heading waits for the version, so it can carry it.
say "  $accent$g_leaf$reset ${bold}Underleaf$reset $version  $dim$platform$reset"
say ""

sha256() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1
  elif command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  elif command -v openssl >/dev/null 2>&1; then openssl dgst -sha256 -r "$1" | cut -d' ' -f1
  fi
}

install_mac_app() {
  mkdir -p "$app_dir"
  # ditto keeps the app's signature; nothing here sets the quarantine flag, so
  # Gatekeeper lets the ad-hoc signed app open without a warning.
  rm -rf "$app_dir/.Underleaf.app.new"
  ditto "$tmp/app/Underleaf.app" "$app_dir/.Underleaf.app.new"
  rm -rf "$app_dir/Underleaf.app"
  mv "$app_dir/.Underleaf.app.new" "$app_dir/Underleaf.app"
  # Tell Launch Services (Launchpad, Spotlight, Open With) about it now.
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$app_dir/Underleaf.app" >/dev/null 2>&1 || true
}

install_linux_app() {
  mkdir -p "$app_home" "$data/applications" "$data/icons/hicolor/512x512/apps" "$data/mime/packages"
  rm -rf "$app_home/.Underleaf.new" "$app_home/.Underleaf.old"
  cp -R "$tmp/app/Underleaf" "$app_home/.Underleaf.new"
  [ -d "$app_home/Underleaf" ] && mv "$app_home/Underleaf" "$app_home/.Underleaf.old"
  mv "$app_home/.Underleaf.new" "$app_home/Underleaf"
  rm -rf "$app_home/.Underleaf.old"
  cp "$app_home/Underleaf/resources/icon.png" "$data/icons/hicolor/512x512/apps/underleaf.png"
  # The app rewrites these two at start (apps/desktop/src/file-types.ts), so a moved install stays right.
  cat > "$data/applications/underleaf.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Underleaf
GenericName=Document Editor
Comment=Write beautiful documents
Exec="$app_home/Underleaf/underleaf-desktop" %F
Icon=underleaf
Terminal=false
Categories=Office;WordProcessor;
MimeType=application/vnd.underleaf+json;application/vnd.underleaf+zip;
StartupNotify=true
StartupWMClass=Underleaf
Actions=new-document;

[Desktop Action new-document]
Name=New Document
Exec="$app_home/Underleaf/underleaf-desktop" --new-document
DESKTOP
  cat > "$data/mime/packages/underleaf.xml" <<'MIME'
<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="application/vnd.underleaf+json">
    <comment>Underleaf document</comment>
    <sub-class-of type="application/json"/>
    <icon name="underleaf"/>
    <glob pattern="*.underleaf"/>
  </mime-type>
  <mime-type type="application/vnd.underleaf+zip">
    <comment>Underleaf document package</comment>
    <sub-class-of type="application/zip"/>
    <icon name="underleaf"/>
    <glob pattern="*.uleaf"/>
  </mime-type>
</mime-info>
MIME
  command -v update-mime-database >/dev/null 2>&1 && update-mime-database "$data/mime" >/dev/null 2>&1 || true
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$data/applications" >/dev/null 2>&1 || true
}

# Downloads one release asset and checks it against SHA256SUMS; returns 1 on any problem.
fetch() {
  name="$1"; out="$2"; label="$3"
  expected=$(awk -v name="$name" '$2 == name || $2 == "*" name { print $1; exit }' "$tmp/SHA256SUMS")
  [ -n "$expected" ] || return 1
  download "$base/$name" "$out" "$label" || return 1
  # shasum is Perl, which warns on stderr about a locale the system lacks.
  [ "$(sha256 "$out" 2>/dev/null)" = "$expected" ]
}

app_installed=0
want_app=1
[ "${UNDERLEAF_NO_APP:-0}" = 1 ] && want_app=0
# A Linux machine without a desktop session (a server over SSH) gets the command line only.
if [ "$os" = linux ] && [ -z "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then want_app=0; fi
if [ "$want_app" = 1 ]; then
  if [ "$os" = darwin ]; then
    app_dir="${UNDERLEAF_APP_DIR:-$HOME/Applications}"; app_path="$app_dir/Underleaf.app"
  else
    app_home="${UNDERLEAF_APP_DIR:-$HOME/.local/share/underleaf}"; app_path="$app_home/Underleaf"
    data="${XDG_DATA_HOME:-$HOME/.local/share}"
  fi
  if fetch "underleaf-desktop-$os-$arch.tar.gz" "$tmp/app.tgz" "App"; then
    app_size=$fetched_bytes
    mkdir -p "$tmp/app"
    if [ "$os" = darwin ]; then step=install_mac_app; else step=install_linux_app; fi
    if run_step "App" "Installing" tar -xzf "$tmp/app.tgz" -C "$tmp/app" && run_step "App" "Installing" "$step"; then
      ok "App" "$(tilde "$app_path") $g_dot $(human "$app_size")"
      app_installed=1
    else
      warn "Could not install the app to $(tilde "$app_path")."
    fi
  else
    warn "The app download for $os-$arch failed or does not match its checksum."
  fi
fi

cli_installed=0
# With the app installed, the command line is the app's own `underleaf-mcp` (one program), linked
# rather than downloaded again: it updates with the app, and the app keeps the link.
if [ "$app_installed" = 1 ]; then
  if [ "$os" = darwin ]; then app_cli="$app_path/Contents/MacOS/underleaf-mcp"; else app_cli="$app_path/underleaf-mcp"; fi
fi
if [ "${UNDERLEAF_NO_CLI:-0}" != 1 ] && [ -n "${app_cli:-}" ] && [ -x "$app_cli" ]; then
  mkdir -p "$install_dir"
  ln -sfn "$app_cli" "$install_dir/.underleaf.new" && mv -f "$install_dir/.underleaf.new" "$install_dir/underleaf"
  ok "Command line" "$(tilde "$install_dir/underleaf") $g_dot linked to the app"
  cli_installed=1
elif [ "${UNDERLEAF_NO_CLI:-0}" != 1 ]; then
  if fetch "underleaf-cli-$os-$arch" "$tmp/underleaf" "Command line"; then
    mkdir -p "$install_dir"
    # Replace by rename so a running copy keeps working.
    cp "$tmp/underleaf" "$install_dir/.underleaf.new"
    chmod 755 "$install_dir/.underleaf.new"
    mv -f "$install_dir/.underleaf.new" "$install_dir/underleaf"
    ok "Command line" "$(tilde "$install_dir/underleaf") $g_dot $(human "$fetched_bytes")"
    cli_installed=1
  else
    warn "The command line download for $os-$arch failed or does not match its checksum."
  fi
fi
[ "$app_installed" = 1 ] || [ "$cli_installed" = 1 ] || fail "Nothing was installed."

case ":$PATH:" in
  *":$install_dir:"*) on_path=1 ;;
  *) on_path=0 ;;
esac
path_added=0
if [ "$cli_installed" = 1 ] && [ "$on_path" = 0 ] && [ "${UNDERLEAF_NO_MODIFY_PATH:-0}" != 1 ]; then
  line="export PATH=\"$install_dir:\$PATH\""
  touched=
  for rc in "$HOME/.zshrc" "$HOME/.bashrc" "$HOME/.bash_profile" "$HOME/.profile"; do
    case "$rc" in
      */.zshrc) [ "$(basename "${SHELL:-}")" = zsh ] || [ -f "$rc" ] || continue ;;
      *) [ -f "$rc" ] || continue ;;
    esac
    if ! grep -qsF "$install_dir" "$rc"; then
      printf '\n# Underleaf\n%s\n' "$line" >> "$rc"
      touched="$touched${touched:+, }$(tilde "$rc")"
    fi
  done
  # A fresh account may have no startup file yet: make the one its shell reads.
  if [ -z "$touched" ]; then
    case "$(basename "${SHELL:-sh}")" in
      zsh) rc="$HOME/.zshrc" ;;
      bash) if [ "$os" = darwin ]; then rc="$HOME/.bash_profile"; else rc="$HOME/.bashrc"; fi ;;
      *) rc="$HOME/.profile" ;;
    esac
    printf '# Underleaf\n%s\n' "$line" >> "$rc"
    touched=$(tilde "$rc")
  fi
  if [ -d "$HOME/.config/fish" ]; then
    mkdir -p "$HOME/.config/fish/conf.d"
    printf 'fish_add_path "%s"\n' "$install_dir" > "$HOME/.config/fish/conf.d/underleaf.fish"
    touched="$touched${touched:+, }fish"
  fi
  if [ -n "$touched" ]; then ok "PATH" "added to $touched"; path_added=1; fi
fi

# What to do next, with commands in the accent color.
cmd() { printf '%s%s%s' "$accent" "$1" "$reset"; }
# Prints text wrapped to the terminal (at most 80 columns), each line indented by
# $1. A double-quoted run ("…/Application Support/…") is never split, so a path
# copied out of the wrapped text still works.
wrap() {
  printf '%s\n' "$2" | awk -v indent="$1" -v width="$(( cols < 80 ? cols : 80 ))" '{
    n = split($0, words, " "); line = ""; open = 0; word = ""
    for (i = 1; i <= n; i++) {
      word = word (word == "" ? "" : " ") words[i]
      open = (open + gsub(/"/, "\"", words[i])) % 2
      if (open) continue
      if (line != "" && length(indent line " " word) > width) { print indent line; line = word }
      else line = line (line == "" ? "" : " ") word
      word = ""
    }
    if (word != "") line = line (line == "" ? "" : " ") word
    if (line != "") print indent line
  }' >&2
}
say ""
if [ "$app_installed" = 1 ]; then
  if [ "$os" = darwin ]; then
    say "  ${bold}Underleaf is ready.$reset"
    say "  Open it from Launchpad or Spotlight, or run $(cmd "open -a Underleaf")."
  else
    say "  ${bold}Underleaf is ready.$reset"
    say "  Open it from your applications menu."
  fi
else
  if [ "$on_path" = 1 ] || [ "$path_added" = 1 ]; then try=underleaf; else try="$(tilde "$install_dir")/underleaf"; fi
  say "  ${bold}The Underleaf command line is ready.$reset"
  say "  Try $(cmd "$try --help")."
fi
[ "$path_added" = 1 ] && say "  ${dim}Open a new terminal first so your shell finds underleaf.$reset"
# The setup prompt (src/lib/agent-setup-prompt.ts, same words): the agent connects itself to Underleaf.
if [ "$cli_installed" = 1 ]; then
  "$install_dir/underleaf" skill install >/dev/null 2>&1 || true
  if [ "$os" = darwin ]; then docs="$HOME/Library/Application Support/Underleaf/Documents"; else docs="${XDG_DATA_HOME:-$HOME/.local/share}/Underleaf/Documents"; fi
  mkdir -p "$docs" 2>/dev/null || true
  server="\"$install_dir/underleaf\" mcp serve --root \"$docs\""
  prompt="Connect yourself to Underleaf, my document editor, so you can read, edit and print my Underleaf documents as PDFs. Underleaf is a local MCP server that talks over stdin and stdout. The whole line is: \"$install_dir/underleaf\" mcp serve --root \"$docs\". Add it to your own app's MCP settings, for every project, under the name \"underleaf\", the way your app normally adds MCP servers (its own command, or its MCP config file). Keep every other server and setting exactly as it is. Then tell me to restart you so the Underleaf tools load."
  # On a terminal the prompt also goes to the clipboard, so it is one paste away.
  copied=0
  if [ "$tty" = 1 ]; then
    if [ "$os" = darwin ] && command -v pbcopy >/dev/null 2>&1; then
      printf '%s' "$prompt" | pbcopy 2>/dev/null && copied=1
    elif [ -n "${WAYLAND_DISPLAY:-}" ] && command -v wl-copy >/dev/null 2>&1; then
      printf '%s' "$prompt" | wl-copy >/dev/null 2>&1 && copied=1
    elif [ -n "${DISPLAY:-}" ] && command -v xclip >/dev/null 2>&1; then
      printf '%s' "$prompt" | xclip -selection clipboard >/dev/null 2>&1 && copied=1
    fi
  fi
  say ""
  say "  ${bold}Use it from your agent$reset"
  if [ "$copied" = 1 ]; then
    say "  Paste this into Claude, Codex, Cursor or any other agent. ${green}It is on your clipboard.$reset"
  else
    say "  Paste this into Claude, Codex, Cursor or any other agent:"
  fi
  say ""
  wrap "    " "$prompt"
  say ""
  printf '%s' "$dim" >&2
  wrap "  " "Or add it yourself as a local (stdio) MCP server, as in ChatGPT's desktop app under Settings > MCP servers:"
  printf '%s' "$reset" >&2
  say ""
  say "    $(cmd "$server")"
fi
say ""
