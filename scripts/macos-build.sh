#!/usr/bin/env bash
#
# Build Jot for your own Mac, or to give away outside the App Store, with
# iCloud:
#
#   JOT_SIGN_IDENTITY="Apple Development: Your Name (ABCDE12345)" \
#   JOT_PROVISION_PROFILE=~/Downloads/Jot_Mac.provisionprofile \
#   npm run build:macos
#
# The profile and the identity belong together: a Mac App Development
# profile (with this Mac in it) with an Apple Development certificate, or
# a Developer ID profile with a Developer ID Application one. The App ID
# io.natelaffan.ennousjot needs iCloud Documents with both containers of
# src-tauri/icloud/Entitlements.plist: Jot's own and Ennous's.
#
# With neither set it builds without iCloud, signed ad hoc. macOS lets
# that one read the iCloud folders once a signed build (the iPhone's
# counts) has made them, but iCloud won't tell it when something changes.
#
# Arguments go on to `tauri build`.
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
PLISTBUDDY="${PLISTBUDDY:-/usr/libexec/PlistBuddy}"
fail() { echo "✗ $*" >&2; exit 1; }
[[ "$(uname -s)" == "Darwin" ]] || fail "macOS builds need a Mac."

if [[ -z "${JOT_SIGN_IDENTITY:-}" && -z "${JOT_PROVISION_PROFILE:-}" ]]; then
  echo "▸ Building without iCloud (JOT_SIGN_IDENTITY and JOT_PROVISION_PROFILE aren't set)…"
  exec npm run tauri -- build "$@" --config '{"bundle":{"macOS":{"signingIdentity":"-"}}}'
fi
: "${JOT_SIGN_IDENTITY:?Set JOT_SIGN_IDENTITY to the identity that goes with the profile}"
: "${JOT_PROVISION_PROFILE:?Set JOT_PROVISION_PROFILE to a profile that goes with the identity}"
[[ -f "$JOT_PROVISION_PROFILE" ]] || fail "No provisioning profile at $JOT_PROVISION_PROFILE"

BUNDLE_ID="$(node -p "require('./src-tauri/tauri.conf.json').identifier")"
OUT="$ROOT/src-tauri/target/icloud"
mkdir -p "$OUT"
PROFILE="$(cd "$(dirname "$JOT_PROVISION_PROFILE")" && pwd)/$(basename "$JOT_PROVISION_PROFILE")"
security cms -D -i "$PROFILE" > "$OUT/profile.plist" 2>/dev/null || fail "Can't read the provisioning profile $PROFILE."

# The values of one of the profile's entitlements, one a line.
granted() {
  "$PLISTBUDDY" -c "Print :Entitlements:$1" "$OUT/profile.plist" 2>/dev/null | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' || true
}
# Signed for a container the profile doesn't grant, macOS won't open the app.
for container in iCloud.io.natelaffan.ennousjot iCloud.io.natelaffan.ennouswriter; do
  granted com.apple.developer.ubiquity-container-identifiers | grep -qxF "$container" \
    || fail "The profile doesn't grant $container. Tick it for the App ID $BUNDLE_ID (iCloud, Edit), then make the profile again."
done
TEAM_ID="$("$PLISTBUDDY" -c 'Print :TeamIdentifier:0' "$OUT/profile.plist" 2>/dev/null)" || fail "The profile names no team."

ENTITLEMENTS="$OUT/Entitlements.plist"
rm -f "$ENTITLEMENTS"
"$PLISTBUDDY" -c "Add :com.apple.application-identifier string $TEAM_ID.$BUNDLE_ID" \
  -c "Add :com.apple.developer.team-identifier string $TEAM_ID" \
  -c "Merge src-tauri/icloud/Entitlements.plist" "$ENTITLEMENTS" >/dev/null
ENVIRONMENT_KEY=com.apple.developer.icloud-container-environment
for environment in Production Development; do
  if granted "$ENVIRONMENT_KEY" | grep -qxF "$environment"; then
    "$PLISTBUDDY" -c "Add :$ENVIRONMENT_KEY string $environment" "$ENTITLEMENTS"
    break
  fi
done
plutil -lint "$ENTITLEMENTS" >/dev/null || fail "The generated entitlements don't parse: $ENTITLEMENTS"

node -e '
  const [signingIdentity, entitlements, infoPlist, profile, out] = process.argv.slice(1);
  const macOS = { signingIdentity, entitlements, infoPlist, files: { "embedded.provisionprofile": profile } };
  require("fs").writeFileSync(out, JSON.stringify({ bundle: { macOS } }, null, 2));
' "$JOT_SIGN_IDENTITY" "$ENTITLEMENTS" "$ROOT/src-tauri/icloud/Info.plist" "$PROFILE" "$OUT/tauri.icloud.json"

echo "▸ Building with iCloud…"
STARTED="$OUT/started"
touch "$STARTED"
npm run tauri -- build "$@" --config "$OUT/tauri.icloud.json"

APP="$(find src-tauri/target -path '*/release/bundle/macos/*.app' -prune -newer "$STARTED" -print | head -n 1)"
[[ -n "$APP" ]] || fail "No app was built."
"$PLISTBUDDY" -c "Print :NSUbiquitousContainers" "$APP/Contents/Info.plist" >/dev/null 2>&1 \
  || fail "The app's Info.plist doesn't name its iCloud container."
codesign -d --entitlements - "$APP" 2>/dev/null | grep -q ubiquity-container-identifiers \
  || fail "The app isn't signed with the iCloud entitlements."
echo "✓ $APP. Open it once before moving it anywhere: macOS checks the profile against the signature only then."
