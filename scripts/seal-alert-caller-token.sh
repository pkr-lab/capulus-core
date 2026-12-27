#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/seal.sh"
creds="${ALERT_CALLER_CREDENTIALS:-$HOME/alert-caller-token-2026-10-17.txt}"
caller_values="$repo_root/argocd/apps/tech/alert-caller/values.yaml"
monitoring_values="$repo_root/argocd/apps/tech/monitoring/values.yaml"

[[ -f "$creds" ]] || { echo "Fehler: $creds fehlt" >&2; exit 1; }
[[ -f "$caller_values" && -f "$monitoring_values" ]] || { echo "Fehler: values.yaml fehlt" >&2; exit 1; }
require_cmd kubeseal

token="$(sed -n 's/^alert_caller_token=//p' "$creds" | head -n 1)"
[[ "$token" =~ ^[0-9a-f]{64}$ ]] || { echo "Fehler: alert_caller_token in $creds fehlt oder hat falsches Format" >&2; exit 1; }
grep -qE '^    SIP_PASSWORD: "' "$caller_values" || { echo "Fehler: Schluessel SIP_PASSWORD fehlt in $caller_values" >&2; exit 1; }
grep -qE '^alertCallerToken:$' "$monitoring_values" || { echo "Fehler: Block alertCallerToken fehlt in $monitoring_values" >&2; exit 1; }

caller_sealed="$(seal_value "$token" alert-caller alert-caller-secrets "kubeseal lieferte nichts fuer alert-caller-secrets")"
monitoring_sealed="$(seal_value "$token" monitoring alert-caller-token "kubeseal lieferte nichts fuer alert-caller-token")"

if grep -qE '^    ALERT_CALLER_TOKEN: "' "$caller_values"; then
  sed -i -E "s|^(    ALERT_CALLER_TOKEN: \")[^\"]*(\")|\1${caller_sealed}\2|" "$caller_values"
else
  sed -i -E "/^    SIP_PASSWORD: \"/a\\    ALERT_CALLER_TOKEN: \"${caller_sealed}\"" "$caller_values"
fi
sed -i -E "/^alertCallerToken:\$/,/^  encryptedData:/{s|^(  enabled: ).*|\1true|;s|^(  encryptedData: ).*|\1\"${monitoring_sealed}\"|}" "$monitoring_values"

echo "versiegelt: ${caller_values#"$repo_root"/}"
echo "versiegelt: ${monitoring_values#"$repo_root"/}"
