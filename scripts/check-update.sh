#!/usr/bin/env bash
# Vérifie qu'Android acceptera une APK par-dessus une autre : même appli, même signature, numéro de version plus grand.
# Usage : check-update.sh ancienne.apk nouvelle.apk
set -euo pipefail

tool() { command -v "$1" || ls -d "${ANDROID_HOME:-}"/build-tools/*/"$1" | sort -V | tail -1; }
apksigner="$(tool apksigner)"
aapt2="$(tool aapt2)"

signers() { "$apksigner" verify --print-certs "$1" | grep 'certificate SHA-256 digest' | grep -oE '[0-9a-f]{64}' | sort -u; }
package() { "$aapt2" dump badging "$1" | sed -nE "s/^package: name='([^']+)' versionCode='([0-9]+)'.*/\1 \2/p"; }

read -r old_name old_code <<< "$(package "$1")"
read -r new_name new_code <<< "$(package "$2")"
old_signers="$(signers "$1")"
new_signers="$(signers "$2")"

[[ -n "$old_name" && "$old_name" == "$new_name" ]] || { echo "::error::Ce n'est pas la même appli : « $old_name » et « $new_name »."; exit 1; }
[[ "$old_signers" == "$new_signers" ]] || { echo "::error::La signature a changé : il faudrait désinstaller l'appli pour la mettre à jour."; exit 1; }
(( new_code > old_code )) || { echo "::error::Le numéro de version n'augmente pas : $old_code puis $new_code."; exit 1; }
echo "Mise à jour possible : $old_name, version $old_code vers $new_code, même signature."
