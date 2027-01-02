#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/seal.sh"
chart="$repo_root/argocd/apps/prod/plaudi"
source_dir="$chart/wissen-intern"
target="$chart/templates/sealedsecret-wissen.yaml"
prod_cert="${PROD_SEALED_CERT:-$HOME/prod-sealed-secrets.pem}"

[[ -s "$prod_cert" ]] || { echo "Fehler: PROD-Zertifikat $prod_cert fehlt" >&2; exit 1; }
require_cmd kubectl kubeseal

files=()
for file in "$source_dir"/*.md; do
  [[ -s "$file" ]] && files+=("--from-file=intern__$(basename "$file")=$file")
done
(( ${#files[@]} )) || { echo "Fehler: keine Wissensdateien in $source_dir" >&2; exit 1; }

sealed="$(kubectl create secret generic plaudi-wissen-intern --namespace plaudi "${files[@]}" --dry-run=client -o yaml |
  kubeseal --cert "$prod_cert" --format yaml)"

# Plaudi liest das Wissen nur beim Start: ArgoCD muss das Secret entschlüsselt haben, bevor der Pod neu startet.
sealed="$(sed '0,/^metadata:$/s//metadata:\n  annotations:\n    argocd.argoproj.io\/sync-wave: "-1"/' <<<"$sealed")"
printf '%s\n' "$sealed" > "$target"

echo "versiegelt: ${#files[@]} Dateien in ${target#"$repo_root"/}"
