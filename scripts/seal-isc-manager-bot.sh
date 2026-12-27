#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/seal-isc-bot.sh"

isc_bot_init isc-manager-bot

totp="$(ask SEWOBE_TOTP_SECRET | tr -d ' -' | tr 'a-z' 'A-Z')"
[[ "$totp" =~ ^[A-Z2-7]{16,}=*$ ]] || { echo "Fehler: SEWOBE_TOTP_SECRET ist kein Base32-Secret" >&2; exit 1; }

api_token="${API_TOKEN:-$(openssl rand -hex 32)}"

seal ISC_USERNAME "$(ask ISC_USERNAME)"
seal ISC_PASSWORD "$(ask ISC_PASSWORD)"
seal SEWOBE_USERNAME "$(ask SEWOBE_USERNAME)"
seal SEWOBE_PASSWORD "$(ask SEWOBE_PASSWORD)"
seal SEWOBE_TOTP_SECRET "$totp"
seal API_TOKEN "$api_token"

isc_bot_finish ISC-Manager-Bot
