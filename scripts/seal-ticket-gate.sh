#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/seal.sh"
creds="${TICKET_GATE_CREDENTIALS:-$HOME/ticket-gate-credentials-2026-10-30.txt}"
values="$repo_root/argocd/apps/tech/ticket-gate/values.yaml"

require_file "$creds" "$values"
require_cmd kubeseal openssl

read_value() {
  local value
  value="$(sed -n "s/^$1=//p" "$creds" | head -n 1)"
  [[ -n "$value" ]] || { echo "Fehler: $1 in $creds fehlt" >&2; exit 1; }
  printf '%s' "$value"
}

seal() {
  seal_value "$1" ticket-gate ticket-gate-secrets "kubeseal lieferte nichts"
}
hmac_secret="${TICKET_GATE_HMAC_SECRET:-$(openssl rand -hex 32)}"
smtp_user="$(read_value smtp_user)"
smtp_password="$(read_value smtp_password)"
zammad_token="$(read_value zammad_token)"

hmac_sealed="$(seal "$hmac_secret")"
smtp_sealed="$(seal "$smtp_password")"
smtp_user_sealed="$(seal "$smtp_user")"
zammad_sealed="$(seal "$zammad_token")"

sed -i -E \
  -e "/^secrets:\$/,/^[a-z]/{s|^(  enabled: ).*|\1true|;s|^(  encryptedHmacSecret: ).*|\1\"${hmac_sealed}\"|;s|^(  encryptedSmtpPassword: ).*|\1\"${smtp_sealed}\"|;s|^(  encryptedSmtpUsername: ).*|\1\"${smtp_user_sealed}\"|;s|^(  encryptedSmtpFrom: ).*|\1\"${smtp_user_sealed}\"|;s|^(  encryptedZammadToken: ).*|\1\"${zammad_sealed}\"|}" \
  "$values"

echo "versiegelt: ${values#"$repo_root"/}"
