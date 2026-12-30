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
    launch)   model="iPhone 17" ;;
    movie)    model="$large" ;;
    first)    classes=(Tactician); model="iPhone 17" ;;
    standard) classes=(Arcanist BloodStalker); model="iPhone 17" ;;
    upgrade)  model="iPhone 17" ;;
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
finish() {
    # Keep the iPhone 17 booted for its launch, opening, update and class runs.
    if [[ "$1" == standard || "$1" == movie || ( "$1" == large && "$IOS_RUNTIME" != 26.5 ) ]]; then
        node "$bounded" 60 xcrun simctl shutdown "$udid" || true
    fi
}
trap 'code=$?; finish "$1"; exit "$code"' EXIT
mark "Wait for $model"
# Both boot and CoreSimulator's screen service can lag behind on a cold
# host. Continue waiting for the same boot or re-read the same display.
# Never relaunch the game or repeat an input to recover a screenshot.
wait_for_host() {
    local operation="$1" limit="$2" code=0
    shift 2
    node "$bounded" "$limit" xcrun simctl "$@" || code=$?
    if (( code != 124 )); then return "$code"; fi
    mark "$operation timed out. Retry once on the same simulator."
    node "$bounded" "$limit" xcrun simctl "$@"
}
capture() {
    wait_for_host "Screen capture" 180 io "$udid" screenshot "$1"
    test -s "$1"
}
wait_for_host "Boot" 420 bootstatus "$udid" -b
if [[ "$1" == launch || "$1" == large ]]; then
    mark "Check screen service before installing any app"
    capture "$tmp/ready-$udid.png"
fi
dst="platform=iOS Simulator,id=$udid"
configure_test() {
    # Modify documented attachment policies only on the matching UI test.
    # Unknown layouts retain Xcode defaults and never block the journey.
    local manifest="$1"
    python3 - "$manifest" <<'PY'
import plistlib, sys
from pathlib import Path
path = Path(sys.argv[1])
plan = plistlib.loads(path.read_bytes())
def update(value):
    if isinstance(value, dict):
        if 'OpeningTests.xctest' in str(value.get('TestBundlePath', '')):
            value['PreferredScreenCaptureFormat'] = 'screenshots'
            value['SystemAttachmentLifetime'] = 'keepNever'
            value['UserAttachmentLifetime'] = 'keepAlways'
            return True
        return any(update(v) for v in value.values())
    return isinstance(value, list) and any(update(v) for v in value)
if update(plan):
    path.write_bytes(plistlib.dumps(plan, fmt=plistlib.FMT_BINARY))
PY
}
reward_screen() {
    local path="$tmp/attachments-$1"
    node "$bounded" 90 xcrun xcresulttool export attachments --path "$tmp/$1.xcresult" --output-path "$path" || return 1
    # Preserve just our named attachments. Never upload system diagnostics,
    # general app data, or any other files from the test result bundle.
    node --input-type=commonjs - "$path" "$evidence/$1-reward.png" <<'NODE'
const fs = require('node:fs'), join = require('node:path').join;
const [dir, output] = process.argv.slice(2);
const attachments = JSON.parse(fs.readFileSync(join(dir, 'manifest.json'))).flatMap(test => test.attachments);
function preserve(label, file) {
    const entry = attachments.find(item => item?.suggestedHumanReadableName?.includes(label));
    if (!entry || /[\\/]/.test(entry.exportedFileName)) throw Error('Missing named attachment ' + label);
    const png = fs.readFileSync(join(dir, entry.exportedFileName));
    if (!png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a','hex'))) throw Error('Invalid image ' + label);
    fs.writeFileSync(file, png);
}
const reopen = /Reopen([A-Za-z]+)-reward\.png$/.exec(output);
if (reopen) {
    preserve('reopened-', output.replace(reopen[0], reopen[1] + '-reopened.png'));
    process.exit(0);
}
preserve('reward-', output);
if (process.env.IOS_RUNTIME === '26.5' && !output.endsWith('BossFixture-reward.png')) {
    preserve('reopened-', output.replace('reward.png', 'reopened.png'));
}
if (output.endsWith('Tactician-reward.png')) {
    for (const step of ['wrong-target', 'defend', 'confirm', 'map', 'attack']) {
        preserve('checkpoint-' + step, output.replace('reward.png', step + '.png'));
    }
}
NODE
}
testcase() {
    local root="$tmp/base" status=0
    if [[ "$2" == 2 ]]; then root="$products"; fi
    [[ "$(plutil -extract CFBundleVersion raw "$root/Debug-iphonesimulator/App.app/Info.plist")" == "$2" ]]
    configure_test "$root"/*.xctestrun
    mark "Run $1"
    # A filtered test that ran zero cases must never look like a passing run.
    MVM_REWARD="$tmp/$1-fallback.png" MVM_PHONE="$udid" NSUnbufferedIO=YES node "$bounded" 1440 xcodebuild test-without-building \
        -xctestrun "$root"/*.xctestrun -destination "$dst" -parallel-testing-enabled NO \
        -collect-test-diagnostics never \
        "-only-testing:OpeningTests/OpeningTests/test$1" -resultBundlePath "$tmp/$1.xcresult" 2>&1 | tee "$tmp/$1.log" || status=$?
    { grep -E 'MVM_CURRENT_STEP|MVM_COLD_START' "$tmp/$1.log" || true; tail -n 35 "$tmp/$1.log"; } | cut -c 1-400 | tail -n 100 > "$evidence/$1.txt"
    # Retry only a failure to start the runner or obtain a process ID for
    # a fresh install. Never retry an assertion, a started game or a claim.
    if (( status )) && [[ "$2" == 1 && "$1" != Reopen* && -z "${3:-}" ]] &&
       grep -Fq -e "Application '$appID' does not have a process ID" \
          -e 'The test runner crashed while preparing to run tests: OpeningTests-Runner at -[XCTWaiter(StallHandling) handleStalledWait:]' "$tmp/$1.log" &&
       ! grep -Eq 'MVM_CURRENT_STEP|MVM_CAPTURE_REWARD|XCTAssert|XCTFail' "$tmp/$1.log"; then
        mark "$1 runner setup failed before play. Retrying the clean install once."
        mv "$evidence/$1.txt" "$evidence/$1-setup.txt"
        mv "$tmp/$1.xcresult" "$tmp/$1-setup.xcresult"
        clean_install
        testcase "$1" "$2" retry
        return
    fi
    if [[ "$1" == Reopen* ]]; then
        reward_screen "$1"
    elif grep -Fq MVM_CAPTURE_REWARD "$tmp/$1.log"; then
        if ! reward_screen "$1"; then
            mark "Use simulator reward screenshot"
            test -s "$tmp/$1-fallback.png"
            cp "$tmp/$1-fallback.png" "$evidence/$1-reward.png"
        fi
    fi
    if ((status)); then return "$status"; fi
    grep -E 'Executed [1-9][0-9]* tests?, with 0 failures|Test [Cc]ase .*passed' "$tmp/$1.log" >> "$evidence/summary.txt"
    if [[ "$IOS_RUNTIME" == 27.2 && ( "$1" == Reopen* || "$2" == 2 ) ]]; then
        grep -F MVM_COLD_START "$tmp/$1.log" >> "$evidence/summary.txt"
    fi
    if [[ "$2" == 1 && "$1" != Reopen* ]]; then test -s "$evidence/$1-reward.png"; fi
}
# The next independent XCTest checks .notRunning before app.launch().
# XCTest may already have stopped the app at the end of the prior session.
stop_between_tests() {
    mark "Close between test sessions"
    if ! node "$bounded" 120 xcrun simctl terminate "$udid" "$appID"; then
        mark "Checking for a prior exit at the next launch"
    fi
}
opening_save() {
    local data
    data=$(xcrun simctl get_app_container "$udid" "$appID" data)
    node ios-shell/simulator/verify-opening.mjs "$data/Library/Application Support/MagicVMachine/progress.json" "$1" "$tmp/$1-opening.json" "$2" | tee -a "$evidence/summary.txt"
}
opening() {
    testcase "$1" 1
    if [[ "$IOS_RUNTIME" == 27.2 ]]; then
        stop_between_tests
        opening_save "$1" before
        testcase "Reopen$1" 1
        opening_save "$1" after
    fi
    test -s "$evidence/$1-reopened.png"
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
if [[ "$1" == upgrade ]]; then
    appPath="$products/Debug-iphonesimulator/App.app"
    clean_install
    testcase BossFixture 1
    if [[ "$IOS_RUNTIME" == 27.2 ]]; then stop_between_tests; fi
    check_save before
    mark "Install the higher numbered build over the settled boss offer"
    [[ "$(plutil -extract CFBundleVersion raw "$appPath/Info.plist")" == 2 ]]
    xcrun simctl install "$udid" "$appPath"
    installed=$(xcrun simctl get_app_container "$udid" "$appID" app)
    [[ "$(plutil -extract CFBundleVersion raw "$installed/Info.plist")" == 2 ]]
    check_save after
    testcase ClaimAfterUpdate 2
    check_save claimed
    if [[ "$IOS_RUNTIME" == 27.2 ]]; then
        for check in FirstRestore SecondRestore; do
            stop_between_tests
            testcase "$check" 2
            check_save claimed
        done
    fi
    exit 0
fi
result=0
# The system Bash on older images treats an empty array as an unset variable.
# The launch check does not use a test class or an instrumented application.
if [[ "$1" != launch && "$1" != movie ]]; then
    for cls in "${classes[@]}"; do
        clean_install
        # Keep independent journeys running after an individual failure.
        set +e
        (set -e; opening "$cls")
        code=$?
        set -e
        if ((code)); then result="$code"; mark "Failed $cls ($code)"; fi
    done
fi
if [[ "$1" == first || "$1" == standard ]]; then exit "$result"; fi
# Open the same, uninstrumented release binary on both models.
clean_install
mark "Unsigned release"
release="$products/Release-iphonesimulator/App.app"
node "$bounded" 360 xcrun simctl install "$udid" "$release"
mark "Installed unsigned release"
if [[ "$1" == movie ]]; then
    movie="$tmp/launch.mov"
    # Busy hosts sometimes spend the entire fixed recording on SpringBoard.
    # Keep recording the same process until a screenshot actually shows the
    # title, operator and Learn to play, then retain a few seconds of motion.
    MVM_MOVIE="$movie" MVM_PHONE="$udid" node "$bounded" 360 bash -e -c '
        # Only the parent owns the recorder. Nested screenshot timeouts
        # must not expect their own recording start signal.
        unset MVM_MOVIE MVM_PHONE
        echo MVM_RECORD_LAUNCH
        sleep 2
        xcrun simctl launch "$1" "$2"
        sleep 15
        for attempt in 1 2 3 4; do
            frame="$3/recording-$attempt.png"
            if node "$4" 55 xcrun simctl io "$1" screenshot "$frame" &&
                node ios-shell/simulator/check-launch.mjs "$frame"; then
                echo "Recorded launch reached Learn to play"
                sleep 8
                exit 0
            fi
            sleep 10
        done
        echo "Could not verify a painted launch while recording" >&2
        exit 1
    ' mvm "$udid" "$appID" "$tmp" "$bounded"
    if node "$bounded" 150 /usr/bin/avconvert --source "$movie" --preset Preset640x480 --output "$tmp/review.mov" && [[ -s "$tmp/review.mov" ]]; then
        mv "$tmp/review.mov" "$evidence/launch.mov"
    else
        mark "Keep original recording because conversion did not finish"
        mv "$movie" "$evidence/launch.mov"
    fi
else
    node "$bounded" 120 xcrun simctl launch "$udid" "$appID"
fi
sleep 16
mark "Capture release"
capture "$evidence/launch.png"
status=0
node ios-shell/simulator/check-launch.mjs "$evidence/launch.png" || status=$?
if (( status == 2 )); then
    mark "Waiting for the title, portrait and Learn to play in the same process"
    mv "$evidence/launch.png" "$evidence/early.png"
    sleep 30
    capture "$evidence/launch.png"
    node ios-shell/simulator/check-launch.mjs "$evidence/launch.png"
elif (( status )); then
    exit "$status"
fi
shasum -a 256 "$release/App" "$release/Info.plist" | tee -a "$evidence/summary.txt"
exit "$result"
