#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/seal.sh"
creds="${NTFY_CREDENTIALS:-$HOME/ntfy-credentials-2026-10-17.txt}"

require_file "$creds"
require_cmd kubeseal

read_token() {
  local value
  value="$(sed -n "s/^$1=//p" "$creds" | head -n 1)"
  [[ "$value" =~ ^tk_[A-Za-z0-9]+$ ]] || { echo "Fehler: $1 in $creds fehlt oder hat falsches Format" >&2; exit 1; }
  printf '%s' "$value"
}

seal_into() {
  local token="$1" namespace="$2" name="$3" values="$4" sealed
  require_file "$values"
  grep -qE '^  ntfyToken:$' "$values" || { echo "Fehler: Block ntfyToken fehlt in $values" >&2; exit 1; }
  sealed="$(printf '%s' "$token" | kubeseal_raw "$namespace" "$name")"
  [[ -n "$sealed" ]] || { echo "Fehler: kubeseal lieferte nichts fuer $name" >&2; exit 1; }
  sed -i -E "/^  ntfyToken:\$/,/^    encryptedData:/{s|^(    enabled: ).*|\1true|;s|^(    encryptedData: ).*|\1\"${sealed}\"|}" "$values"
  echo "versiegelt: ${values#"$repo_root"/}"
}

publisher="$(read_token publisher_token)"
reader="$(read_token reader_token)"

seal_into "$publisher" ntfy-bridge ntfy-bridge-ntfy-token "$repo_root/argocd/apps/tech/ntfy-bridge/values.yaml"
seal_into "$publisher" alamos-apager alamos-apager-ntfy-token "$repo_root/argocd/apps/tech/alamos-apager/values.yaml"
seal_into "$reader" carplay-api carplay-api-ntfy-token "$repo_root/argocd/apps/tech/carplay-api/values.yaml"
