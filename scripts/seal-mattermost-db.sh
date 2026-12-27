#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/seal.sh"
values="$repo_root/argocd/apps/tech/mattermost/values.yaml"

require_file "$values"
require_cmd kubeseal openssl

password="${MATTERMOST_DB_PASSWORD:-$(openssl rand -base64 32 | tr -d '=+/' | head -c 32)}"
datasource="postgres://mattermost:${password}@mattermost-postgresql:5432/mattermost?sslmode=disable&connect_timeout=10"

seal() {
  seal_value "$1" mattermost mattermost-secrets "kubeseal lieferte nichts"
}
datasource_sealed="$(seal "$datasource")"
password_sealed="$(seal "$password")"

sed -i -E \
  -e "s|^(  encryptedDatasource: \").*(\")\$|\1${datasource_sealed}\2|" \
  -e "s|^(  encryptedPostgresPassword: \").*(\")\$|\1${password_sealed}\2|" \
  "$values"

echo "versiegelt: ${values#"$repo_root"/}"
echo
echo "Datenbank-Passwort (nur jetzt sichtbar, fuer ansible-vault encrypt_string in capulus-ansible):"
echo "$password"
