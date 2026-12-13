#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() {
  echo "Aufruf: $0" >&2
  echo "Legt die Konfigurationsebene (automation.ipad_config, config_profile, config_app, Spalte ipad_group.config_key, Sichten enrollment_config, enrollment_profile und allowlist_app) in der laufenden MDM-Datenbank an." >&2
  echo "Ordnet beim ersten Lauf alle vorhandenen Gruppen, Profile und Standard-Apps (app_catalog.standard) der Konfiguration Ausbildung-Schwimmtraining zu und legt Small Config leer an. Mehrfaches Ausfuehren ist unschaedlich." >&2
  echo "Setzt voraus, dass scripts/mdm-migrate-abgleich.sh schon gelaufen ist." >&2
  echo "Noetig, weil automation-schema.sql nur beim allerersten Start der Datenbank ausgefuehrt wird." >&2
  exit 1
}
[[ $# -eq 0 ]] || usage

need kubectl

db_psql() {
  kubectl -n "$mdm_namespace" exec -i deploy/mdm-postgres -- sh -c 'psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-postgres}" -d nanomdm "$@"' psql "$@"
}

db_psql < "$mdm_chart_dir/files/automation-migration-konfig.sql"

echo
echo "Konfigurationen, Gruppen und iPads:"
db_psql -c "SELECT c.name AS konfiguration, c.shutdown_weekly AS herunterfahren, c.remove_extra_apps AS zusaetzliche_entfernen, g.name AS gruppe, i.serial_number, i.name AS ipad, i.enabled FROM automation.ipad_config c LEFT JOIN automation.ipad_group g ON g.config_key = c.key LEFT JOIN automation.ipad i ON i.group_key = g.key ORDER BY 1, 4, 6"

echo "Standard-Apps je Konfiguration:"
db_psql -c "SELECT c.name AS konfiguration, a.name AS app, a.adam_id FROM automation.config_app ca JOIN automation.ipad_config c ON c.key = ca.config_key JOIN automation.app_catalog a ON a.adam_id = ca.adam_id ORDER BY 1, 2"

echo "Angemeldete iPads ohne Konfiguration (bekommen ab jetzt keine Profile und Apps mehr automatisch):"
db_psql -c "SELECT d.serial_number, e.id AS enrollment_id FROM public.enrollments e JOIN public.devices d ON d.id = e.device_id WHERE e.type = 'Device' AND e.enabled AND NOT EXISTS (SELECT 1 FROM automation.enrollment_config ec WHERE ec.enrollment_id = e.id) ORDER BY 1"

echo "Einzel-Apps (automation.ipad_app) fuer iPads ohne Konfiguration (werden nicht mehr abgeglichen):"
db_psql -c "SELECT ia.serial_number, a.name AS app FROM automation.ipad_app ia JOIN automation.app_catalog a ON a.adam_id = ia.adam_id WHERE NOT EXISTS (SELECT 1 FROM automation.ipad i JOIN automation.ipad_group g ON g.key = i.group_key WHERE i.serial_number = ia.serial_number AND i.enabled AND g.config_key IS NOT NULL) ORDER BY 1, 2"
