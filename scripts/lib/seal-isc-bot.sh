source "$(dirname "${BASH_SOURCE[0]}")/seal.sh"

isc_bot_init() {
  values="$repo_root/argocd/apps/tech/$1/values.yaml"
  namespace="$1"
  secret_name="$1-secrets"
  require_file "$values"
  require_cmd kubeseal openssl
}

seal() {
  local sealed
  sealed="$(printf '%s' "$2" | kubeseal_raw "$namespace" "$secret_name")"
  [[ -n "$sealed" ]] || die "kubeseal lieferte nichts fuer $1"
  sed -i -E "s|^(    $1: \")[^\"]*(\")|\1${sealed}\2|" "$values"
}

isc_bot_finish() {
  sed -i -E "s|^(  enabled: ).*|\1true|; s|^(replicaCount: ).*|\11|" "$values"

  echo "versiegelt: ${values#"$repo_root"/}"
  echo "API_TOKEN fuer das n8n-Credential '$1 API-Token' (Header Authorization: Bearer <Token>): $api_token"
}
