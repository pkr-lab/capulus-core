#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/seal-isc-bot.sh"

isc_bot_init isc-anwesenheit-bot

api_token="${API_TOKEN:-$(openssl rand -hex 32)}"

# Erst alles abfragen: nur eine Zuweisung bricht bei leerer Eingabe ab, bevor etwas versiegelt wird.
isc_username="$(ask ISC_USERNAME)"
isc_password="$(ask ISC_PASSWORD)"

seal ISC_USERNAME "$isc_username"
seal ISC_PASSWORD "$isc_password"
seal API_TOKEN "$api_token"

isc_bot_finish ISC-Anwesenheit-Bot
