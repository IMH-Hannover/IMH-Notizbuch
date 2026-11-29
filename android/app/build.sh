#!/usr/bin/env bash
# Baut die Android-Huelle direkt mit den Werkzeugen des Android-SDK (ohne Gradle).
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
[ -n "$SDK" ] || { echo "Android-SDK nicht gefunden (ANDROID_HOME)"; exit 1; }
BT=$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)
PLAT=$(ls -d "$SDK"/platforms/android-[0-9][0-9] | sort -V | tail -1)
echo "Build-Tools: $BT / Plattform: $PLAT"
rm -rf out && mkdir -p out/classes out/dex
"$BT/aapt2" compile --dir res -o out/res.zip
"$BT/aapt2" link -o out/unaligned.apk --manifest AndroidManifest.xml -I "$PLAT/android.jar" out/res.zip \
  --min-sdk-version 26 --target-sdk-version 34 --version-code "${GITHUB_RUN_NUMBER:-1}" --version-name "0.${GITHUB_RUN_NUMBER:-0}"
javac -source 11 -target 11 -Xlint:-options -cp "$PLAT/android.jar" -d out/classes $(find src -name '*.java')
"$BT/d8" --lib "$PLAT/android.jar" --min-api 26 --output out/dex $(find out/classes -name '*.class')
(cd out/dex && zip -q ../unaligned.apk classes.dex)
"$BT/zipalign" -f 4 out/unaligned.apk out/aligned.apk
if [ -n "${KEYSTORE_B64:-}" ]; then echo "$KEYSTORE_B64" | base64 -d > out/sign.jks; KS_PASS="${KEYSTORE_PASS:?}"; echo "Signatur: fester Schluessel"
else KS_PASS=android; keytool -genkeypair -keystore out/sign.jks -storepass android -keypass android -alias app -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=IMH Notizbuch Test" >/dev/null 2>&1; echo "Signatur: Testschluessel (nur fuer diesen Build)"; fi
"$BT/apksigner" sign --ks out/sign.jks --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" --out out/imh-notizbuch.apk out/aligned.apk
"$BT/apksigner" verify --print-certs out/imh-notizbuch.apk | head -2
rm -f out/sign.jks
ls -l out/imh-notizbuch.apk
