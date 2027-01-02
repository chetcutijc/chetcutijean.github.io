#!/bin/sh
# Xcode runs this on every build. It packs the web app into the iPhone app, laid out as on the
# website, so both always use the same files.
set -eu
WEB="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/web"
rm -rf "$WEB"
mkdir -p "$WEB/hikes/icons" "$WEB/lib" "$WEB/garmin"
cd "$SRCROOT/.."
for file in index.html style.css app.js chart.js data.js live.js outside.js route.js map.json notices.json; do cp "hikes/$file" "$WEB/hikes/"; done
cp hikes/icons/* "$WEB/hikes/icons/"
cp lib/overpass* "$WEB/lib/"
cp garmin/*.gpx "$WEB/garmin/"
