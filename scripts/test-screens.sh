#!/usr/bin/env bash
# Joue les parcours de .maestro sur un émulateur déjà démarré. Il faut Maestro et adb.
# Usage : test-screens.sh appli.apk [ancienne.apk] ; avec l'ancienne, teste aussi la mise à jour (même signature pour les deux).
# Captures et journaux vont dans le dossier de SCREENS_OUTPUT.
set -euo pipefail

apk="$1"
old_apk="${2:-}"
flows="$(cd "$(dirname "$0")/.." && pwd)/.maestro"
output="${SCREENS_OUTPUT:-$(mktemp -d)}"
package=app.garagemap

# Les parcours effacent les données de l'appli : jamais sur un vrai téléphone.
serial="$(adb get-serialno)"
[[ "$serial" == emulator-* ]] || { echo "Ces tests effacent l'inventaire : ils refusent tout appareil autre qu'un émulateur ($serial)." >&2; exit 1; }

mkdir -p "$output"
finish() {
  local status=$?
  adb logcat -d > "$output/logcat.txt" || true
  # L'essentiel aussi dans la sortie : les fichiers joints à la CI ne sont pas toujours à portée.
  if (( status )); then
    echo '--- Journal de l'"'"'appli'
    grep -E "$package|ReactNative|AndroidRuntime|SoLoader|SQLite| F (DEBUG|libc) " "$output/logcat.txt" | tail -300 || true
  fi
  echo "Captures et journaux : $output"
}
trap finish EXIT
adb logcat -G 16M
# Sans cela, « L'interface système ne répond pas », fréquent au démarrage de l'émulateur, couvrirait l'écran. Un plantage de l'appli fait toujours échouer le parcours.
adb shell settings put global hide_error_dialogs 1

failed=0
play() { maestro test --test-output-dir "$output/$1" "$flows/$2" || { failed=1; return 1; }; }

adb uninstall "$package" > /dev/null 2>&1 || true
if [[ -n "$old_apk" ]]; then
  adb install "$old_apk"
  if play avant mise-a-jour/avant.yaml; then
    adb install -r "$apk"
    play apres mise-a-jour/apres.yaml || true
  fi
fi
# Chaque parcours repart d'une appli vide : un échec plus haut n'empêche pas les suivants.
adb install -r "$apk"
play parcours parcours || true
exit "$failed"
