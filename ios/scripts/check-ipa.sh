#!/usr/bin/env bash
# Checks the shape of UniHub.ipa and UniHub-full.ipa that build-ipa.sh made,
# then rehearses a re-sign of the full file with a certificate made here.
# Usage: check-ipa.sh <dir with both files and SHA256SUMS> [--release]
# --release adds the checks of a release tag: the version equals package.json.
set -euo pipefail

dir=$(cd "${1:?directory with the .ipa files}" && pwd)
release=${2:-}
root=$(cd "$(dirname "$0")/.." && pwd)
app_id=io.github.mrksrus.unihub.sideload
groups='{"com.apple.security.application-groups":["group.io.github.mrksrus.unihub.sideload"]}'
version=$(sed -n 's/^MARKETING_VERSION *= *//p' "$root/Config/Version.xcconfig")
pre_release=$(sed -n 's/^UNIHUB_PRE_RELEASE *= *//p' "$root/Config/Version.xcconfig")
usage_keys=(NSCameraUsageDescription NSMicrophoneUsageDescription NSFaceIDUsageDescription NSContactsUsageDescription NSLocalNetworkUsageDescription NSPhotoLibraryAddUsageDescription)

work=$(mktemp -d)
keychain="$work/rehearsal.keychain-db"
trap 'security delete-keychain "$keychain" 2>/dev/null || true; rm -rf "$work"' EXIT

checks=0 failures=0 name=-
check() { # check <what> <command...>
  local what=$1; shift
  checks=$((checks + 1))
  if "$@" >/dev/null 2>&1; then echo "ok   $name: $what"; else echo "FAIL $name: $what"; failures=$((failures + 1)); fi
}
raw() { plutil -extract "$2" raw -o - "$1"; }
json() { plutil -extract "$2" json -o - "$1"; }
is() { [[ "$1" == "$2" ]]; }
none() { [[ -z "$(find "$@" -print -quit)" ]]; }
entitlements() { codesign -d --entitlements - --xml "$1" 2>/dev/null | plutil -convert json -o - - 2>/dev/null; }
signature_flags() { codesign -dv "$1" 2>&1 | sed -n 's/.*flags=0x[0-9a-f]*(\(.*\)).*/\1/p'; }
only_payload() { ! unzip -Z1 "$1" | grep -vqE '^Payload/(UniHub\.app/.*)?$'; }
links_stay_inside() { # every symbolic link resolves inside the bundle
  local link target
  while IFS= read -r link; do
    target=$(realpath "$link" 2>/dev/null) || return 1
    [[ "$target" == "$1"/* ]] || return 1
  done < <(find "$1" -type l)
}
ios_arm64() { is "$(lipo -archs "$1")" arm64 && vtool -show-build "$1" | grep -qE '^ *platform IOS$' && vtool -show-build "$1" | grep -qE '^ *minos 26\.0$'; }
unsigned_or_linker() { local f; f=$(signature_flags "$1"); [[ -z "$f" || "$f" == *linker-signed* ]] && [[ -z "$(entitlements "$1")" ]]; }
adhoc_with_group() { local f; f=$(signature_flags "$1"); [[ "$f" == *adhoc* && "$f" != *linker-signed* ]] && is "$(entitlements "$1")" "$groups"; }
# The Device check's origin (App/DeviceCheck), long enough to be stored as a plain string in the binary.
device_check() { grep -qa 'unihub-check://device' "$1"; }
no_device_check() { ! device_check "$1"; }
signed_by_rehearsal() { codesign -dvv "$1" 2>&1 | grep -q '^Authority=UniHub CI rehearsal$' && is "$(entitlements "$1")" "$groups"; }

# check_bundle <app> <channel>: what both files share
check_bundle() {
  local app=$1 info=$1/Info.plist key
  check "the executable is executable" test -x "$app/UniHub"
  check "symbolic links stay inside the bundle" links_stay_inside "$app"
  check "no hidden files" none "$app" -name '.*'
  check "no framework or library" none "$app" \( -name '*.framework' -o -name '*.dylib' \)
  check "bundle id $app_id" is "$(raw "$info" CFBundleIdentifier)" "$app_id"
  check "version $version" is "$(raw "$info" CFBundleShortVersionString)" "$version"
  check "a numeric build" grep -qE '^[0-9]+$' <<<"$(raw "$info" CFBundleVersion)"
  check "minimum iOS 26.0" is "$(raw "$info" MinimumOSVersion)" 26.0
  check "iPhone only" is "$(json "$info" UIDeviceFamily)" '[1]'
  check "the unihub scheme" is "$(json "$info" CFBundleURLTypes.0.CFBundleURLSchemes)" '["unihub"]'
  check "background mode audio only" is "$(json "$info" UIBackgroundModes)" '["audio"]'
  for key in "${usage_keys[@]}"; do check "usage text $key" test -n "$(raw "$info" "$key")"; done
  check "channel $2" is "$(raw "$info" UniHubChannel)" "$2"
  check "arm64 for iOS, minimum 26.0" ios_arm64 "$app/UniHub"
  check "a privacy manifest" plutil -lint "$app/PrivacyInfo.xcprivacy"
  if [[ "$release" == --release ]]; then
    check "version equals package.json" is "$version" "$(raw "$root/../package.json" version)"
    check "no Device check" no_device_check "$app/UniHub"
  elif [[ "$pre_release" == YES ]]; then
    check "the Device check of a pre-release" device_check "$app/UniHub"
  fi
}

name=SHA256SUMS
check "both files match their checksums" bash -c "cd '$dir' && shasum -a 256 -c SHA256SUMS"

name=UniHub.ipa
unzip -q "$dir/UniHub.ipa" -d "$work/sideload"
app="$work/sideload/Payload/UniHub.app"
check "only Payload/UniHub.app" only_payload "$dir/UniHub.ipa"
check_bundle "$app" sideload
check "no extensions" test ! -e "$app/PlugIns"
check "no provisioning profile" none "$app" -name embedded.mobileprovision
check "no code signature" none "$app" -name _CodeSignature
check "no signature but the linker's, no entitlement" unsigned_or_linker "$app/UniHub"

name=UniHub-full.ipa
unzip -q "$dir/UniHub-full.ipa" -d "$work/full"
app="$work/full/Payload/UniHub.app"
extensions=("$app"/PlugIns/*)
ext=${extensions[0]}
check "only Payload/UniHub.app" only_payload "$dir/UniHub-full.ipa"
check_bundle "$app" full
check "exactly one extension" is "${#extensions[@]}:${ext##*.}" 1:appex
check "the WidgetKit extension point" is "$(raw "$ext/Info.plist" NSExtension.NSExtensionPointIdentifier)" com.apple.widgetkit-extension
check "extension id under the app's" grep -qE "^${app_id//./\\.}\.[A-Za-z0-9-]+$" <<<"$(raw "$ext/Info.plist" CFBundleIdentifier)"
check "extension has the app's version and build" is "$(raw "$ext/Info.plist" CFBundleShortVersionString)/$(raw "$ext/Info.plist" CFBundleVersion)" "$(raw "$app/Info.plist" CFBundleShortVersionString)/$(raw "$app/Info.plist" CFBundleVersion)"
check "extension arm64 for iOS, minimum 26.0" ios_arm64 "$ext/$(raw "$ext/Info.plist" CFBundleExecutable)"
check "extension privacy manifest" plutil -lint "$ext/PrivacyInfo.xcprivacy"
check "no provisioning profile" none "$app" -name embedded.mobileprovision
check "the signature verifies strictly" codesign --verify --strict --deep "$app"
check "extension ad hoc with exactly the App Group" adhoc_with_group "$ext"
check "app ad hoc with exactly the App Group" adhoc_with_group "$app"

# Re-sign rehearsal: what a re-signing tool does, with a certificate made here.
name=rehearsal
cat > "$work/cert.cnf" <<'CNF'
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = UniHub CI rehearsal
[ext]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
CNF
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 1 -config "$work/cert.cnf" -keyout "$work/key.pem" -out "$work/cert.pem" 2>/dev/null
/usr/bin/openssl pkcs12 -export -inkey "$work/key.pem" -in "$work/cert.pem" -out "$work/id.p12" -passout pass:rehearsal
security create-keychain -p rehearsal "$keychain"
security unlock-keychain -p rehearsal "$keychain"
security import "$work/id.p12" -k "$keychain" -P rehearsal -T /usr/bin/codesign >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k rehearsal "$keychain" >/dev/null
identity=$(/usr/bin/openssl x509 -in "$work/cert.pem" -noout -fingerprint -sha1 | sed 's/.*=//; s/://g')
copy="$work/resign/UniHub.app"
mkdir -p "$work/resign"
ditto "$app" "$copy"
codesign -d --entitlements - --xml "$copy/PlugIns/${ext##*/}" > "$work/ext.entitlements" 2>/dev/null
codesign -d --entitlements - --xml "$copy" > "$work/app.entitlements" 2>/dev/null
codesign --force --sign "$identity" --keychain "$keychain" --timestamp=none --generate-entitlement-der --entitlements "$work/ext.entitlements" "$copy/PlugIns/${ext##*/}"
codesign --force --sign "$identity" --keychain "$keychain" --timestamp=none --generate-entitlement-der --entitlements "$work/app.entitlements" "$copy"
check "re-signed copy verifies strictly" codesign --verify --strict --deep --verbose=2 "$copy"
check "extension re-signed with the App Group" signed_by_rehearsal "$copy/PlugIns/${ext##*/}"
check "app re-signed with the App Group" signed_by_rehearsal "$copy"

echo "check-ipa: $checks checks, $failures failed"
[[ $failures -eq 0 ]]
