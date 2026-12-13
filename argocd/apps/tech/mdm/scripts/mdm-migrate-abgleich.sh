#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() {
  echo "Aufruf: $0" >&2
  echo "Legt die Tabellen und Spalten fuer den App-Abgleich (automation.ipad_app, automation.ipad_app_ist, app_catalog.standard) in der laufenden MDM-Datenbank an. Mehrfaches Ausfuehren ist unschaedlich." >&2
  echo "Noetig, weil automation-schema.sql nur beim allerersten Start der Datenbank ausgefuehrt wird." >&2
  exit 1
}
[[ $# -eq 0 ]] || usage

need kubectl
kubectl -n "$mdm_namespace" exec -i deploy/mdm-postgres -- sh -c 'psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-postgres}" -d nanomdm' < "$mdm_chart_dir/files/automation-migration-abgleich.sql"
kubectl -n "$mdm_namespace" exec deploy/mdm-postgres -- sh -c 'psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-postgres}" -d nanomdm -c "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA automation TO mdmauto"'
echo "App-Abgleich-Tabellen sind angelegt, die Rechte fuer mdmauto gesetzt."
