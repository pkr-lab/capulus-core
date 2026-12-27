#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/seal-isc-bot.sh"

isc_bot_init isc-anwesenheit-bot

api_token="${API_TOKEN:-$(openssl rand -hex 32)}"

seal ISC_USERNAME "$(ask ISC_USERNAME)"
seal ISC_PASSWORD "$(ask ISC_PASSWORD)"
seal API_TOKEN "$api_token"

isc_bot_finish ISC-Anwesenheit-Bot
