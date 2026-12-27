#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/seal.sh"
garage_values="$repo_root/argocd/apps/tech/garage/values.yaml"
argo_values="$repo_root/argocd/apps/tech/argo-workflows/values.yaml"

require_cmd kubeseal openssl

seal() {
  seal_value "$1" "$2" "$3" "kubeseal lieferte nichts fuer $2/$3"
}

set_value() {
  local file="$1" key="$2" value="$3"
  grep -qE "^  ${key}:" "$file" || { echo "Fehler: ${key} fehlt in $file" >&2; exit 1; }
  sed -i -E "s|^(  ${key}: ).*|\1\"${value}\"|" "$file"
}

rpc_secret="$(openssl rand -hex 32)"
access_key="GK$(openssl rand -hex 12)"
secret_key="$(openssl rand -hex 32)"

# Erst alles versiegeln: scheitert kubeseal, bricht die Zuweisung ab und die Values bleiben unveraendert.
garage_rpc="$(seal "$rpc_secret" garage garage-secrets)"
garage_access="$(seal "$access_key" garage garage-secrets)"
garage_secret="$(seal "$secret_key" garage garage-secrets)"
argo_access="$(seal "$access_key" argo-workflows argo-artifacts-s3)"
argo_secret="$(seal "$secret_key" argo-workflows argo-artifacts-s3)"

set_value "$garage_values" encryptedRpcSecret "$garage_rpc"
set_value "$garage_values" encryptedAccessKey "$garage_access"
set_value "$garage_values" encryptedSecretKey "$garage_secret"
set_value "$argo_values" encryptedAccessKey "$argo_access"
set_value "$argo_values" encryptedSecretKey "$argo_secret"

echo "versiegelt: ${garage_values#"$repo_root"/}, ${argo_values#"$repo_root"/}"
echo "Access-Key-ID: $access_key"
