#!/usr/bin/env bash
# Baut die Test-App direkt mit den Werkzeugen des Android-SDK (ohne Gradle).
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
[ -n "$SDK" ] || { echo "Android-SDK nicht gefunden (ANDROID_HOME)"; exit 1; }
BT=$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)
PLAT=$(ls -d "$SDK"/platforms/android-[0-9][0-9] | sort -V | tail -1)
echo "Build-Tools: $BT / Plattform: $PLAT"
rm -rf out && mkdir -p out/classes out/dex
"$BT/aapt2" link -o out/unaligned.apk --manifest AndroidManifest.xml -I "$PLAT/android.jar" \
  --min-sdk-version 26 --target-sdk-version 34 --version-code "${GITHUB_RUN_NUMBER:-1}" --version-name "1.${GITHUB_RUN_NUMBER:-0}"
javac -source 11 -target 11 -Xlint:-options -cp "$PLAT/android.jar" -d out/classes $(find src -name '*.java')
"$BT/d8" --lib "$PLAT/android.jar" --min-api 26 --output out/dex $(find out/classes -name '*.class')
(cd out/dex && zip -q ../unaligned.apk classes.dex)
"$BT/zipalign" -f 4 out/unaligned.apk out/aligned.apk
keytool -genkeypair -keystore out/test.jks -storepass android -keypass android -alias test -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=IMH Sensortest" >/dev/null 2>&1
"$BT/apksigner" sign --ks out/test.jks --ks-pass pass:android --key-pass pass:android --out out/imh-sensortest.apk out/aligned.apk
"$BT/apksigner" verify --print-certs out/imh-sensortest.apk | head -3
ls -l out/imh-sensortest.apk
