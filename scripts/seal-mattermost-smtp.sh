#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/seal.sh"
values="$repo_root/argocd/apps/tech/mattermost/values.yaml"

require_file "$values"
require_cmd kubeseal

password="${MATTERMOST_SMTP_PASSWORD:-}"
if [[ -z "$password" ]]; then
  read -r -s -p "SMTP-Passwort fuer info@pkr-service.de: " password
  echo
fi
[[ -n "$password" ]] || { echo "Fehler: kein Passwort angegeben" >&2; exit 1; }

sealed="$(printf '%s' "$password" | kubeseal_raw mattermost mattermost-secrets)"
[[ -n "$sealed" ]] || { echo "Fehler: kubeseal lieferte nichts" >&2; exit 1; }

grep -q '^  encryptedSmtpPassword: ' "$values" || { echo "Fehler: encryptedSmtpPassword fehlt in $values" >&2; exit 1; }

python3 - "$values" "$sealed" <<'PY'
import re
import sys

path, sealed = sys.argv[1], sys.argv[2]
with open(path, encoding="utf-8") as fh:
    text = fh.read()
text = re.sub(r'^(  encryptedSmtpPassword: ).*$', lambda m: m.group(1) + '"' + sealed + '"', text, flags=re.M)
with open(path, "w", encoding="utf-8") as fh:
    fh.write(text)
PY

echo "versiegelt: ${values#"$repo_root"/}"
