repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

die() {
  echo "Fehler: $*" >&2
  exit 1
}

require_file() {
  local file
  for file in "$@"; do
    [[ -f "$file" ]] || die "$file fehlt"
  done
}

require_cmd() {
  local cmd
  for cmd in "$@"; do
    command -v "$cmd" >/dev/null || die "$cmd nicht gefunden"
  done
}

kubeseal_raw() {
  kubeseal --raw \
    --namespace "$1" --name "$2" \
    --controller-namespace sealed-secrets --controller-name sealed-secrets-controller \
    --from-file=/dev/stdin
}

seal_value() {
  local sealed
  sealed="$(printf '%s' "$1" | kubeseal_raw "$2" "$3")"
  [[ -n "$sealed" ]] || die "$4"
  printf '%s' "$sealed"
}

ask() {
  local name="$1" value="${!1:-}"
  if [[ -z "$value" ]]; then
    read -rsp "$name: " value
    echo >&2
  fi
  [[ -n "$value" ]] || die "$name ist leer"
  printf '%s' "$value"
}
