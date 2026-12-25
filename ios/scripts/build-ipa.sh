#!/usr/bin/env bash
# Makes both .ipa files from one unsigned device build of UniHub.app:
#   UniHub.ipa       the app alone, no extension, no signature (for Sideloadly)
#   UniHub-full.ipa  app and widget extension, ad hoc signed with the App Group
# plus SHA256SUMS. Usage: build-ipa.sh <path/to/UniHub.app> <output dir>
set -euo pipefail

app=${1:?path to the built UniHub.app}
out=${2:?output directory}
entitlements="$(cd "$(dirname "$0")/.." && pwd)/Config/Full.entitlements"
[[ -f "$app/Info.plist" && -d "$app/PlugIns" ]] || { echo "build-ipa: $app is not a built UniHub.app with its extension" >&2; exit 1; }

mkdir -p "$out"
out=$(cd "$out" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# stage <channel>: a fresh copy of the app in $work/<channel>/Payload/UniHub.app
stage() {
  local dir="$work/$1/Payload"
  mkdir -p "$dir"
  ditto --norsrc --noextattr "$app" "$dir/UniHub.app"
  rm -rf "$dir/UniHub.app/_CodeSignature" "$dir/UniHub.app/embedded.mobileprovision"
  /usr/libexec/PlistBuddy -c "Set :UniHubChannel $1" "$dir/UniHub.app/Info.plist" 2>/dev/null \
    || /usr/libexec/PlistBuddy -c "Add :UniHubChannel string $1" "$dir/UniHub.app/Info.plist"
  echo "$dir/UniHub.app"
}

# pack <channel> <name>: zip Payload/ without extended attributes or resource forks
pack() {
  rm -f "$out/$2"
  (cd "$work/$1" && zip -qrX -y "$out/$2" Payload)
}

sideload=$(stage sideload)
rm -rf "$sideload/PlugIns"
pack sideload UniHub.ipa

full=$(stage full)
# The extension first, the app last: the app's signature seals the signed extension.
for bundle in "$full"/PlugIns/*.appex "$full"; do
  codesign --force --sign - --timestamp=none --generate-entitlement-der --entitlements "$entitlements" "$bundle"
done
pack full UniHub-full.ipa

(cd "$out" && shasum -a 256 UniHub.ipa UniHub-full.ipa > SHA256SUMS && cat SHA256SUMS)
