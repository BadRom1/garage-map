#!/usr/bin/env bash
# Remplace la signature de debug de l'APK par celle du projet. Sans secrets (fork, clé pas encore créée), l'APK reste tel quel.
# Usage : sign-apk.sh fichier.apk ; lit KEYSTORE_BASE64 et KEYSTORE_PASSWORD.
set -euo pipefail

apk="$1"
apksigner="${APKSIGNER:-$(ls -d "${ANDROID_HOME:-}"/build-tools/*/apksigner | sort -V | tail -1)}"

if [[ -z "${KEYSTORE_BASE64:-}" ]]; then
  echo "::warning::Pas de clé de signature : APK signé avec la clé de debug, pour essai seulement."
else
  [[ -n "${KEYSTORE_PASSWORD:-}" ]] || { echo "::error::ANDROID_KEYSTORE_PASSWORD manque."; exit 1; }
  keystore="$(mktemp)"
  trap 'rm -f "$keystore"' EXIT
  base64 -d <<< "$KEYSTORE_BASE64" > "$keystore"
  "$apksigner" sign --ks "$keystore" --ks-type PKCS12 --ks-key-alias garage-map --ks-pass env:KEYSTORE_PASSWORD "$apk"
fi
"$apksigner" verify --print-certs "$apk"
