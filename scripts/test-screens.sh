#!/usr/bin/env bash
# Diagnostic jetable : relance l'appli à vide jusqu'au blocage, puis relève son état.
set -uo pipefail
p=app.garagemap
adb logcat -G 64M; adb root; sleep 3; adb wait-for-device
adb shell settings put global hide_error_dialogs 1
adb install "$1"; adb logcat -c
if maestro test .maestro/lancements.yaml; then echo "AUCUN BLOCAGE"; exit 0; fi
pid=$(adb shell pidof $p); echo "=== pid $pid"
adb shell uiautomator dump /sdcard/u.xml; adb shell cat /sdcard/u.xml | grep -oE '(text|content-desc|package)="[^"]+"' | sort | uniq -c
adb shell dumpsys activity activities | grep -E "ResumedActivity|mCurrentFocus|$p" | head -20
echo "=== journal"; adb logcat -d -v threadtime > l.txt; grep -n "START u0.*$p\|Start proc.*$p" l.txt | tail -3
n=$(grep -n "Start proc.*$p" l.txt | tail -1 | cut -d: -f1); tail -n "+${n:-1}" l.txt | head -450
echo "=== threads"; adb shell debuggerd -b "$pid" | grep -vE "^ +#(1[0-9]|[2-9][0-9]) " | head -700
echo "=== java"; adb shell debuggerd -j "$pid" | head -500
exit 1
