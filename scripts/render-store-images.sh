#!/bin/sh
# Renders the Orca plugin directory images (cover, screenshots, icon) into assets/
# from docs/marketing/store/store.html. Needs Google Chrome. Run from the repository root.
set -eu
CHROME=${CHROME:-"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}
PAGE="file://$(pwd)/docs/marketing/store/store.html"
mkdir -p assets
shoot() { # name width height
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --window-size="$2,$3" --screenshot="assets/$1.png" "$PAGE#$1" >/dev/null 2>&1
  echo "assets/$1.png"
}
for name in cover board start review connect; do shoot "$name" 1600 1000; done
shoot icon 256 256
