#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/seal.sh"

values="$repo_root/argocd/apps/tech/isc-manager-bot/values.yaml"
require_file "$values"
require_cmd kubeseal

hiorg_username="$(ask HIORG_USERNAME)"
hiorg_password="$(ask HIORG_PASSWORD)"

sealed_username="$(seal_value "$hiorg_username" isc-manager-bot isc-manager-bot-secrets "kubeseal lieferte nichts fuer HIORG_USERNAME")"
sealed_password="$(seal_value "$hiorg_password" isc-manager-bot isc-manager-bot-secrets "kubeseal lieferte nichts fuer HIORG_PASSWORD")"

sed -i -E '/^    (- )?HIORG_(USERNAME|PASSWORD)(:.*)?$/d' "$values"
sed -i -E "s|^(    - SEWOBE_TOTP_SECRET)$|\1\n    - HIORG_USERNAME\n    - HIORG_PASSWORD|" "$values"
sed -i -E "s|^(    API_TOKEN: .*)$|    HIORG_USERNAME: \"${sealed_username}\"\n    HIORG_PASSWORD: \"${sealed_password}\"\n\1|" "$values"

grep -q '^    - HIORG_PASSWORD$' "$values" && grep -q '^    HIORG_PASSWORD: ' "$values" || die "values.yaml wurde nicht ergaenzt"
echo "versiegelt: ${values#"$repo_root"/}"
