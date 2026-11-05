#!/bin/sh
set -eu
umask 077
backup() {
  mkdir -p /backups
  target="/backups/starmem-$(date -u +%Y%m%dT%H%M%SZ).dump"
  trap 'rm -f "${target}.partial"' EXIT
  pg_dump --format=custom --no-owner --no-acl --file="${target}.partial"
  pg_restore --list "${target}.partial" >/dev/null
  mv "${target}.partial" "$target"
  find /backups -name 'starmem-*.dump' -mtime +14 -delete
  trap - EXIT
}
if [ "${1:-once}" = loop ]; then
  while :; do
    backup
    sleep 86400
  done
else
  backup
fi
