#!/bin/bash
# 報告アプリ(shiai-line.apk)を作る。
# 要るもの: aapt dalvik-exchange zipalign apksigner(apt)、JDK 21、ANDROID_ALL(android-all の jar)、ANDROID_23(android-23 の android.jar)、
# KEYSTORE と KEYPASS(署名の鍵。リポジトリには置かない)
set -e
cd "$(dirname "$0")"; O=$(mktemp -d); mkdir -p $O/gen $O/classes
# アプリの名前は APP_NAME で変えられる(校名の入った名前は、リポジトリに書かない)
cp -r res $O/res; [ -z "$APP_NAME" ] || printf '<?xml version="1.0" encoding="utf-8"?>\n<resources><string name="app_name">%s</string></resources>\n' "$APP_NAME" > $O/res/values/strings.xml
aapt package -f -m -J $O/gen -M AndroidManifest.xml -S $O/res -I "$ANDROID_23" -0 arsc -F $O/a.apk
javac -nowarn -Xlint:none -encoding UTF-8 --release 8 -cp "$ANDROID_ALL" -d $O/classes $(find src $O/gen -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output=$O/classes.dex $O/classes
(cd $O && aapt add a.apk classes.dex >/dev/null)
zipalign -f -p 4 $O/a.apk $O/b.apk
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYPASS --min-sdk-version 26 --out ../shiai-line.apk $O/b.apk
rm -f ../shiai-line.apk.idsig; rm -rf $O
apksigner verify --min-sdk-version 26 -v ../shiai-line.apk | head -4; ls -l ../shiai-line.apk
