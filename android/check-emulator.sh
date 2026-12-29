#!/usr/bin/env bash
# Runs only on the hosted Ubuntu runner. Never target an attached phone.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == Linux ]]
cd "$(dirname "$0")"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
# New command-line tools may create the AVD outside the directory used
# by emulator. Give the two tools the same disposable location.
export ANDROID_USER_HOME="${RUNNER_TEMP:?}/mvm-android"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
mkdir -p "$ANDROID_AVD_HOME"
image='system-images;android-35;google_apis;x86_64'
sdkmanager --install 'emulator' "$image"
echo no | avdmanager create avd --name mvm --package "$image" --device pixel_6
emulator -list-avds | grep -Fx mvm
sudo chown "$USER" /dev/kvm
emulator -avd mvm -port 5554 -no-window -no-snapshot -no-boot-anim -noaudio \
  -gpu software -memory 3072 > "$RUNNER_TEMP/emulator.log" 2>&1 &
pid=$!
export ANDROID_SERIAL=emulator-5554
trap 'adb -s "$ANDROID_SERIAL" emu kill >/dev/null 2>&1 || true' EXIT
for i in {1..180}; do
  if ! kill -0 "$pid" 2>/dev/null; then
    tail -80 "$RUNNER_TEMP/emulator.log"
    exit 1
  fi
  if [[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; then
    break
  fi
  sleep 2
done
[[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell svc wifi disable
adb shell svc data disable
adb shell dumpsys webviewupdate | grep -F 'Current WebView package'
adb logcat -c
if ! bash gradlew --no-daemon :app:connectedDebugAndroidTest; then
  tail -40 "$RUNNER_TEMP/emulator.log"
  adb logcat -d -s AndroidRuntime:E Capacitor/Console:E TestRunner:E | tail -100
  exit 1
fi
if adb logcat -d -s AndroidRuntime:E Capacitor/Console:E | grep -E 'FATAL EXCEPTION|Uncaught (Error|TypeError|ReferenceError|SyntaxError|RangeError)|Unhandled Promise Rejection'; then
  exit 1
fi
echo 'Android launch, lesson checkpoint, AAC playback and Back passed.'
