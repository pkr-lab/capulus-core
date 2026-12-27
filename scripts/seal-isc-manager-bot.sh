#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/seal-isc-bot.sh"

isc_bot_init isc-manager-bot

totp="$(ask SEWOBE_TOTP_SECRET | tr -d ' -' | tr 'a-z' 'A-Z')"
[[ "$totp" =~ ^[A-Z2-7]{16,}=*$ ]] || { echo "Fehler: SEWOBE_TOTP_SECRET ist kein Base32-Secret" >&2; exit 1; }

api_token="${API_TOKEN:-$(openssl rand -hex 32)}"

# Erst alles abfragen: nur eine Zuweisung bricht bei leerer Eingabe ab, bevor etwas versiegelt wird.
isc_username="$(ask ISC_USERNAME)"
isc_password="$(ask ISC_PASSWORD)"
sewobe_username="$(ask SEWOBE_USERNAME)"
sewobe_password="$(ask SEWOBE_PASSWORD)"

seal ISC_USERNAME "$isc_username"
seal ISC_PASSWORD "$isc_password"
seal SEWOBE_USERNAME "$sewobe_username"
seal SEWOBE_PASSWORD "$sewobe_password"
seal SEWOBE_TOTP_SECRET "$totp"
seal API_TOKEN "$api_token"

isc_bot_finish ISC-Manager-Bot
