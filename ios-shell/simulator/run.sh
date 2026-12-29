#!/usr/bin/env bash
# Run only in a free, disposable hosted Mac job. No development team,
# provisioning profile, physical device, archive, or release upload.
set -euo pipefail
[[ "$RUNNER_OS" == macOS && "$GITHUB_ACTIONS" == true && "$RUNNER_TEMP" == /* ]]
case "$1" in
    standard) classes=(Tactician Arcanist BloodStalker); model="iPhone 17" ;;
    large)    classes=(Annihilator Sentinel Summoner); model="iPhone 18 Pro Max" ;;
    *) exit 2 ;;
esac
evidence="$PWD/test-results/ios"
tmp="$RUNNER_TEMP/mvm"
mkdir -p "$tmp" "$evidence"
appID=uk.co.tayyibshah.magicvmachine
project=ios-shell/ios/App/App.xcodeproj
app=ios-shell/ios/App/App
plutil -lint "$project/project.pbxproj" "$app/Info.plist" "$app/PrivacyInfo.xcprivacy"
grep -q 'CapacitorApp' ios-shell/ios/App/CapApp-SPM/Package.swift
grep -q AppPlugin "$app/capacitor.config.json"
test -L ios-shell/ios/App/CapApp-SPM/symlinks/capacitor-ios
xcrun swiftc -parse-as-library -D SAVE_BRIDGE_TEST ios-shell/native/SaveBridge.swift -o "$tmp/save-tests"
"$tmp/save-tests"
xcrun simctl list devices available --json > "$tmp/devices.json"
udid=$(node -e '
    const devices = require(process.argv[1]).devices;
    const list = Object.entries(devices).filter(([id]) => id.includes(".iOS-27-")).sort().reverse();
    for (const [runtime,phones] of list) {
        const phone = phones.find(d => d.name === process.argv[2] && d.isAvailable);
        if (phone) { console.error(runtime, phone.name); console.log(phone.udid); process.exit(0); }
    }
    throw Error("Missing requested iOS 27 device");
' "$tmp/devices.json" "$model")
video=""
stop_video() {
    if [[ -n "$video" ]]; then
        kill -INT "$video" 2>/dev/null || true
        wait "$video" || true
        video=""
    fi
}
trap 'stop_video; xcrun simctl io "$udid" screenshot "$evidence/end.png" || true; xcrun simctl shutdown "$udid" || true' EXIT
xcrun simctl bootstatus "$udid" -b
version=$(node --input-type=module -e 'import {APP_VERSION} from "./src/version.js"; console.log(APP_VERSION);')
derived="$tmp/build"
dst="platform=iOS Simulator,id=$udid"
common=(-project "$project" -scheme App -destination "$dst" -derivedDataPath "$derived" -parallel-testing-enabled NO
    CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO MARKETING_VERSION="$version")
build() {
    xcodebuild "${common[@]}" -configuration Debug CURRENT_PROJECT_VERSION="$1" build-for-testing -quiet
}
testcase() {
    # A filtered test that ran zero cases must never look like a passing run.
    xcodebuild "${common[@]}" -configuration Debug CURRENT_PROJECT_VERSION="$2" test-without-building \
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
    if [[ "$cls" == Tactician ]]; then
        xcrun simctl io "$udid" recordVideo --codec=h264 "$evidence/first-reward.mov" &
        video=$!
    fi
    testcase "$cls" 1
    stop_video
done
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
xcodebuild "${common[@]}" -configuration Release CURRENT_PROJECT_VERSION=3 build -quiet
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
