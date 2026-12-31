#!/usr/bin/env bash
# Crée la clé qui signe l'appli et l'envoie dans les secrets GitHub du dépôt.
# À lancer une seule fois, sur son propre ordinateur. Relancer ne recrée pas la clé : il renvoie la même.
set -euo pipefail

repo="${GARAGE_MAP_REPO:-BadRom1/garage-map}"
folder="${GARAGE_MAP_KEY_DIR:-$HOME/garage-map-signature}"
keystore="$folder/garage-map.p12"
password="$folder/mot-de-passe.txt"

for tool in keytool openssl gh; do
  command -v "$tool" >/dev/null || { echo "Il manque la commande « $tool »." >&2; exit 1; }
done
gh auth status >/dev/null || { echo "Connecte-toi d'abord avec « gh auth login »." >&2; exit 1; }

umask 077
mkdir -p "$folder"
if [[ ! -e "$keystore" ]]; then
  [[ -s "$password" ]] || openssl rand -hex 24 > "$password"
  keytool -genkeypair -storetype PKCS12 -keystore "$keystore" -storepass:file "$password" \
    -alias garage-map -keyalg RSA -keysize 4096 -validity 10000 -dname 'CN=Garage Map'
fi
# Échoue si la clé et le mot de passe ne vont pas ensemble : rien de faux n'est envoyé.
keytool -list -keystore "$keystore" -storepass:file "$password" -alias garage-map

base64 -w0 "$keystore" | gh secret set ANDROID_KEYSTORE_BASE64 --repo "$repo"
tr -d '\n' < "$password" | gh secret set ANDROID_KEYSTORE_PASSWORD --repo "$repo"

cat <<END

C'est fait. Garde une copie de tout le dossier $folder ailleurs que sur cet ordinateur,
par exemple dans ton gestionnaire de mots de passe. GitHub ne permet pas de relire les secrets :
sans ce dossier, il faudrait un jour désinstaller l'appli pour la mettre à jour.
END
