#!/usr/bin/env bash
# Developer install: build from this checkout and drop the bundle where the
# Desktop renderer loads it.
#
# For a normal install that receives upstream updates, use the package instead:
#
#   hermes plugins install Apartment38/hermes-timeout-meter --enable
#   hermes plugins update hermes-timeout-meter
#
#   ./install.sh            build + install as a standalone desktop plugin
#   ./install.sh --dry      build only, do not touch the installed copy
#   ./install.sh --force    overwrite even when a package install owns the folder
#
# Sources live here; the app loads the single concatenated file from
# $HERMES_HOME/desktop-plugins/<id>/plugin.js.
set -euo pipefail

BUILD="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOME_DIR="${HERMES_HOME:-$HOME/.hermes}"
DEST="$HOME_DIR/desktop-plugins/hermes-timeout-meter"
PKG="$HOME_DIR/plugins/hermes-timeout-meter"

file_bytes() {
  wc -c < "$1" | tr -d '[:space:]'
}

cd "$BUILD"
node build.mjs

if [[ "${1:-}" == "--dry" ]]; then
  echo "dry run: built $(file_bytes desktop/plugin.js) bytes, not installed"
  exit 0
fi

# Linked dev package (~/.hermes/plugins/<id> -> this checkout): the app watches
# desktop/plugin.js here and syncs its own copy, and the backend half loads
# from the package folder — nothing to copy by hand.
if [[ -L "$PKG" ]]; then
  echo "linked package detected: $PKG -> $(readlink -f "$PKG")"
  echo "built $(file_bytes desktop/plugin.js) bytes; the app syncs the desktop copy itself."
  echo "backend route still needs: hermes plugins enable hermes-timeout-meter, then restart the Desktop app once."
  exit 0
fi

# A package install owns ~/.hermes/plugins/hermes-timeout-meter and is where upstream
# updates land. Writing a hand-built bundle into the desktop copy used to shadow
# it silently: the two files drifted, Electron stopped recognising its own copy,
# and updates never reached the UI.
if [[ -e "$PKG/.git" && "${1:-}" != "--force" ]]; then
  cat >&2 <<'EOF'
refusing to overwrite: a package install owns this plugin.

  ~/.hermes/plugins/hermes-timeout-meter   <- installed from git, receives updates
  ~/.hermes/desktop-plugins/...  <- where the app loads the Desktop half from

Run `hermes plugins update hermes-timeout-meter` for a normal update, or rerun this with
--force to shadow the package with a build from this checkout.
EOF
  exit 1
fi

mkdir -p "$DEST"
install -m 0644 desktop/plugin.js "$DEST/plugin.js"
echo "installed: $DEST/plugin.js ($(file_bytes "$DEST/plugin.js") bytes)"
echo "note: standalone install has no backend half; the Clarify timeout row falls back to config.get reads."
