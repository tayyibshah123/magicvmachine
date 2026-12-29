#!/usr/bin/env bash
# Compile once per runtime, before CoreSimulator needs memory and CPU.
# Nothing requires an Apple account or a physical-device signing identity.
set -euo pipefail
[[ "$RUNNER_OS" == macOS && "$GITHUB_ACTIONS" == true && "$RUNNER_TEMP" == /* ]]
tmp="$RUNNER_TEMP/mvm"
evidence="$PWD/test-results/ios/compile"
mkdir -p "$tmp" "$evidence"
project=ios-shell/ios/App/App.xcodeproj
app=ios-shell/ios/App/App
plutil -lint "$project/project.pbxproj" "$app/Info.plist" "$app/PrivacyInfo.xcprivacy"
grep -q 'CapacitorApp' ios-shell/ios/App/CapApp-SPM/Package.swift
grep -q AppPlugin "$app/capacitor.config.json"
test -L ios-shell/ios/App/CapApp-SPM/symlinks/capacitor-ios
version=$(node --input-type=module -e 'import {APP_VERSION} from "./src/version.js"; console.log(APP_VERSION);')
arch=$(uname -m)
[[ "$arch" == arm64 || "$arch" == x86_64 ]]
derived="$tmp/build"
products="$derived/Build/Products"
common=(-project "$project" -scheme App -destination 'generic/platform=iOS Simulator'
    -sdk iphonesimulator -derivedDataPath "$derived" -jobs 2 -showBuildTimingSummary
    ARCHS="$arch" ONLY_ACTIVE_ARCH=NO CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO MARKETING_VERSION="$version")
compile() {
    local log="$tmp/build-$2.log" status=0
    echo "Building $1 $2 for $arch" | tee -a "$evidence/summary.txt"
    node ios-shell/simulator/bounded.mjs 660 xcodebuild "${common[@]}" -configuration "$1" CURRENT_PROJECT_VERSION="$2" "$3" > "$log" 2>&1 || status=$?
    # Keep a bounded diagnostic. Never archive an entire Xcode build tree.
    { grep -E 'error:|fatal error:|::error::' "$log" || true; tail -n 55 "$log"; } |
        cut -c 1-640 | tail -n 90 | tee "$evidence/build-$2.txt"
    if ((status)); then return "$status"; fi
    local bundle="$products/$1-iphonesimulator/App.app"
    [[ "$(plutil -extract CFBundleVersion raw "$bundle/Info.plist")" == "$2" ]]
    xcrun lipo "$bundle/App" -verify_arch "$arch"
    shasum -a 256 "$bundle/App" "$bundle/Info.plist" | tee -a "$evidence/summary.txt"
}
case "$1" in
    debug)
        compile Debug 1 build-for-testing
        # Preserve build A before building B incrementally in the same cache.
        # Both test manifests resolve their paths relative to __TESTROOT__.
        mkdir -p "$tmp/base"
        ditto "$products/Debug-iphonesimulator" "$tmp/base/Debug-iphonesimulator"
        cp "$products"/*.xctestrun "$tmp/base/"
        compile Debug 2 build-for-testing
        for root in "$tmp/base" "$products"; do
            manifests=("$root"/*.xctestrun)
            [[ ${#manifests[@]} == 1 ]]
            plutil -lint "${manifests[0]}"
            plutil -p "${manifests[0]}" > "$tmp/manifest.txt"
            grep -F 'OpeningTests.xctest' "$tmp/manifest.txt"
            grep -F '__TESTROOT__' "$tmp/manifest.txt" >/dev/null
            tests=$(find "$root/Debug-iphonesimulator" -path '*/OpeningTests.xctest/OpeningTests' -print | sed -n '1p')
            test -f "$tests"
            xcrun lipo "$tests" -verify_arch "$arch"
        done
        ;;
    release)
        compile Release 3 build
        release="$products/Release-iphonesimulator/App.app"
        test ! -e "$release/probe.js"
        test -f "$release/PrivacyInfo.xcprivacy"
        test -f "$release/public/ios-start.js"
        if grep -aFq 'MVM_SIMULATOR_PROBE' "$release/App"; then exit 1; fi
        ;;
    *) exit 2 ;;
esac
