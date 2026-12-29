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
tmp="$RUNNER_TEMP/mvm"
products="$tmp/build/Build/Products"
mkdir -p "$tmp" "$evidence"
appID=uk.co.tayyibshah.magicvmachine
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
node "$bounded" 360 xcrun simctl bootstatus "$udid" -b
dst="platform=iOS Simulator,id=$udid"
testcase() {
    local movie="" root="$tmp/base" status=0
    if [[ "$1" == Tactician ]]; then movie="$tmp/first-reward.mov"; fi
    if [[ "$2" == 2 ]]; then root="$products"; fi
    [[ "$(plutil -extract CFBundleVersion raw "$root/Debug-iphonesimulator/App.app/Info.plist")" == "$2" ]]
    mark "Run $1"
    # A filtered test that ran zero cases must never look like a passing run.
    MVM_MOVIE="$movie" MVM_PHONE="$udid" NSUnbufferedIO=YES node "$bounded" 780 xcodebuild test-without-building \
        -xctestrun "$root"/*.xctestrun -destination "$dst" -parallel-testing-enabled NO \
        "-only-testing:OpeningTests/OpeningTests/test$1" -resultBundlePath "$tmp/$1.xcresult" 2>&1 | tee "$tmp/$1.log" || status=$?
    { grep -F MVM_CURRENT_STEP "$tmp/$1.log" || true; tail -n 35 "$tmp/$1.log"; } | cut -c 1-400 | tail -n 100 > "$evidence/$1.txt"
    if [[ -n "$movie" && -s "$movie" ]]; then
        mark "Compress simulator evidence"
        node "$bounded" 180 /usr/bin/avconvert --source "$movie" --preset Preset640x480 --output "$evidence/first-reward.mov"
        test -s "$evidence/first-reward.mov"
    fi
    if ((status)); then return "$status"; fi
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
appPath="$products/Debug-iphonesimulator/App.app"
for cls in "${classes[@]}"; do
    clean_install
    testcase "$cls" 1
done
if [[ "$1" == first ]]; then exit 0; fi
if [[ "$1" == standard ]]; then
    clean_install
    testcase BossFixture 1
    check_save before
    [[ "$(plutil -extract CFBundleVersion raw "$appPath/Info.plist")" == 2 ]]
    xcrun simctl install "$udid" "$appPath"
    check_save after
    testcase ClaimAfterUpdate 2
    check_save claimed
fi
# Open the same, uninstrumented release binary on both models.
clean_install
mark "Unsigned release"
release="$products/Release-iphonesimulator/App.app"
xcrun simctl install "$udid" "$release"
xcrun simctl launch "$udid" "$appID"
sleep 6
xcrun simctl io "$udid" screenshot "$evidence/launch.png"
shasum -a 256 "$release/App" "$release/Info.plist" | tee -a "$evidence/summary.txt"
