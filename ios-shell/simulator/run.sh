#!/usr/bin/env bash
# Run only in a free, disposable hosted Mac job. No development team,
# provisioning profile, physical device, archive, or release upload.
set -euo pipefail
[[ "$RUNNER_OS" == macOS && "$GITHUB_ACTIONS" == true && "$RUNNER_TEMP" == /* ]]
case "$IOS_RUNTIME" in
    27.2) large="iPhone 18 Pro Max" ;;
    26.5) large="iPhone 17 Pro Max" ;;
    *) exit 2 ;;
esac
case "$1" in
    first)    classes=(Tactician); model="iPhone 17" ;;
    standard) classes=(Arcanist BloodStalker); model="iPhone 17" ;;
    large)    classes=(Annihilator Sentinel Summoner); model="$large" ;;
    *) exit 2 ;;
esac
evidence="$PWD/test-results/ios/$1"
tmp="$RUNNER_TEMP/mvm/${1/first/standard}"
mkdir -p "$tmp" "$evidence"
appID=uk.co.tayyibshah.magicvmachine
project=ios-shell/ios/App/App.xcodeproj
app=ios-shell/ios/App/App
plutil -lint "$project/project.pbxproj" "$app/Info.plist" "$app/PrivacyInfo.xcprivacy"
grep -q 'CapacitorApp' ios-shell/ios/App/CapApp-SPM/Package.swift
grep -q AppPlugin "$app/capacitor.config.json"
test -L ios-shell/ios/App/CapApp-SPM/symlinks/capacitor-ios
xcrun simctl list devices available --json > "$tmp/devices.json"
udid=$(node -e '
    const devices = require(process.argv[1]).devices;
    const runtime = "com.apple.CoreSimulator.SimRuntime.iOS-" + process.env.IOS_RUNTIME.replace(".", "-");
    const phone = devices[runtime]?.find(d => d.name === process.argv[2] && d.isAvailable);
    if (!phone) throw Error("Missing " + process.argv[2] + " on " + runtime);
    console.log(phone.udid);
' "$tmp/devices.json" "$model")
echo "iOS $IOS_RUNTIME $model" | tee "$evidence/summary.txt"
mark() {
    echo "$(date -u '+%T UTC') $*" | tee -a "$evidence/summary.txt"
}
bounded=ios-shell/simulator/bounded.mjs
trap 'node "$bounded" 20 xcrun simctl io "$udid" screenshot "$evidence/end.png" || true; node "$bounded" 30 xcrun simctl shutdown "$udid" || true' EXIT
mark "Boot $model"
node "$bounded" 180 xcrun simctl bootstatus "$udid" -b
version=$(node --input-type=module -e 'import {APP_VERSION} from "./src/version.js"; console.log(APP_VERSION);')
derived="$tmp/build"
dst="platform=iOS Simulator,id=$udid"
common=(-project "$project" -scheme App -destination "$dst" -derivedDataPath "$derived" -parallel-testing-enabled NO
    CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO MARKETING_VERSION="$version")
build() {
    mark "Build for UI tests $1"
    node "$bounded" 420 xcodebuild "${common[@]}" -configuration Debug CURRENT_PROJECT_VERSION="$1" build-for-testing -quiet
}
testcase() {
    local movie=""
    if [[ "$1" == Tactician ]]; then movie="$evidence/first-reward.mov"; fi
    mark "Run $1"
    # A filtered test that ran zero cases must never look like a passing run.
    MVM_MOVIE="$movie" MVM_PHONE="$udid" node "$bounded" 360 xcodebuild "${common[@]}" -configuration Debug CURRENT_PROJECT_VERSION="$2" test-without-building \
        "-only-testing:OpeningTests/OpeningTests/test$1" -resultBundlePath "$tmp/$1.xcresult" | tee "$tmp/$1.log"
    grep -E 'Executed [1-9][0-9]* tests?, with 0 failures|Test [Cc]ase .*passed' "$tmp/$1.log" >> "$evidence/summary.txt"
}
clean_install() {
    if xcrun simctl get_app_container "$udid" "$appID" app >/dev/null 2>&1; then
        xcrun simctl uninstall "$udid" "$appID"
    fi
}
check_save() {
    local data
    data=$(xcrun simctl get_app_container "$udid" "$appID" data)
    node ios-shell/simulator/verify-save.mjs "$data/Library/Application Support/MagicVMachine/progress.json" "$1" "$tmp/boss.json" | tee -a "$evidence/summary.txt"
}
appPath="$derived/Build/Products/Debug-iphonesimulator/App.app"
build 1
for cls in "${classes[@]}"; do
    clean_install
    testcase "$cls" 1
done
if [[ "$1" == first ]]; then exit 0; fi
if [[ "$1" == standard ]]; then
    clean_install
    testcase BossFixture 1
    check_save before
    build 2
    [[ "$(plutil -extract CFBundleVersion raw "$appPath/Info.plist")" == 2 ]]
    xcrun simctl install "$udid" "$appPath"
    check_save after
    testcase ClaimAfterUpdate 2
    check_save claimed
fi
# Build without test counters and open this exact uninstrumented simulator app.
clean_install
mark "Unsigned release"
node "$bounded" 420 xcodebuild "${common[@]}" -configuration Release CURRENT_PROJECT_VERSION=3 build -quiet
release="$derived/Build/Products/Release-iphonesimulator/App.app"
test ! -e "$release/probe.js"
test -f "$release/PrivacyInfo.xcprivacy"
test -f "$release/public/ios-start.js"
if grep -aFq 'MVM_SIMULATOR_PROBE' "$release/App"; then exit 1; fi
xcrun simctl install "$udid" "$release"
xcrun simctl launch "$udid" "$appID"
sleep 6
xcrun simctl io "$udid" screenshot "$evidence/launch.png"
shasum -a 256 "$release/App" "$release/Info.plist" | tee -a "$evidence/summary.txt"
