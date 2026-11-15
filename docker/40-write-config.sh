#!/bin/sh
# Writes /config.json for the page from the container's environment. Runs once at start-up
# (the nginx image runs every script in /docker-entrypoint.d/).
set -eu

if [ -z "${API_BASE_URL:-}" ]; then
  echo "API_BASE_URL is not set: the app will show 'This deployment has no /config.json'." >&2
  exit 0
fi

case "$API_BASE_URL" in
  http://*|https://*) ;;
  *) echo "API_BASE_URL must start with http:// or https://" >&2; exit 1 ;;
esac
case "$API_BASE_URL" in
  *\"*|*\\*|*" "*) echo "API_BASE_URL contains characters that are not allowed" >&2; exit 1 ;;
esac

printf '{ "apiBaseUrl": "%s" }\n' "$API_BASE_URL" > /usr/share/nginx/html/config.json
