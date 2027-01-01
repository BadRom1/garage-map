#!/usr/bin/env bash
# Diagnostic jetable : quelle fenêtre est au premier plan quand un parcours échoue ?
set -uo pipefail
p=app.garagemap; mode="$2"
adb logcat -G 64M; adb root; sleep 3; adb wait-for-device
echo "=== au départ"; adb shell dumpsys window | grep -E "mCurrentFocus|Application (Error|Not)" 
adb shell settings put global hide_error_dialogs 1; sleep 3
echo "=== après le réglage"; adb shell dumpsys window | grep -E "mCurrentFocus|Application (Error|Not)"
adb install "$1"; adb logcat -c
( while sleep 3; do echo "FOCUS $(date +%T) $(adb shell dumpsys window | grep -E 'mCurrentFocus|Application (Error|Not)' | sort -u | tr -s ' \n' ' ')"; done > focus.txt ) & w=$!
dump() {
  pid=$(adb shell pidof $p); echo "=== échec $1, pid $pid"
  adb shell uiautomator dump /sdcard/u.xml >/dev/null; adb shell cat /sdcard/u.xml | grep -oE '(text|content-desc)="[^"]+"' | sort | uniq -c
  adb shell dumpsys window | grep -E "mCurrentFocus|Application (Error|Not)"
}
for n in 1 2 3; do
  if [ "$mode" = boucle ]; then maestro test .maestro/lancements.yaml > m.txt 2>&1 || { grep -E "FAILED" m.txt; grep -c "Assert.*COMPLETED" m.txt; dump $n; }
  else maestro test .maestro/parcours > m.txt 2>&1; grep -E "\[(Passed|Failed)" m.txt; fi
  echo "=== tour $n fini $(date +%T)"
done
kill $w
echo "=== fenêtres"; sed -E 's/^FOCUS [0-9:]+ //; s/Window\{[0-9a-f]+/Window{/g' focus.txt | sort | uniq -c | sort -rn | head -20
grep -E "Application (Error|Not)" focus.txt | head -60
echo "=== ActivityManager"; adb logcat -d -v threadtime | grep -E "ANR in|ANR |Process .* has died|FATAL|am_anr|Killing .*(launcher|$p)|Force stopping|Skipping" | grep -E "ANR|FATAL|launcher|garagemap" | tail -80
