#!/usr/bin/env bash
# The Ubuntu runners also enable unrelated vendor feeds. Only Ubuntu supplies
# the virtual display and PDF utilities used by the desktop checks.
set -euo pipefail
sources=/etc/apt/sources.list.d/ubuntu.sources
if [[ ! -s "$sources" ]]; then sources=/etc/apt/sources.list; fi
apt=(sudo apt-get -o "Dir::Etc::sourcelist=$sources" -o Dir::Etc::sourceparts=-)
"${apt[@]}" update
"${apt[@]}" install -y xvfb "$@"
