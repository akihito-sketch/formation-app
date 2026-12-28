#!/bin/bash
# 通知係のアプリ(shiai-line.apk)を作る。
# 要るもの: aapt dalvik-exchange zipalign apksigner(apt)、JDK 21、ANDROID_ALL(android-all の jar)、ANDROID_23(android-23 の android.jar)、
# KEYSTORE と KEYPASS(署名の鍵。リポジトリには置かない)
set -e
cd "$(dirname "$0")"; O=$(mktemp -d); mkdir -p $O/gen $O/classes
aapt package -f -m -J $O/gen -M AndroidManifest.xml -S res -I "$ANDROID_23" -0 arsc -F $O/a.apk
javac -nowarn -Xlint:none -encoding UTF-8 --release 8 -cp "$ANDROID_ALL" -d $O/classes $(find src $O/gen -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output=$O/classes.dex $O/classes
(cd $O && aapt add a.apk classes.dex >/dev/null)
zipalign -f -p 4 $O/a.apk $O/b.apk
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYPASS --min-sdk-version 26 --out ../shiai-line.apk $O/b.apk
rm -f ../shiai-line.apk.idsig; rm -rf $O
apksigner verify --min-sdk-version 26 -v ../shiai-line.apk | head -4; ls -l ../shiai-line.apk
