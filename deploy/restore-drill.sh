#!/bin/sh
# Restore only into a dedicated temporary database, never into the live database.
set -eu
case "${1:-}" in
  /backups/starmem-*.dump) archive="$1" ;;
  *) echo "Usage: restore-drill.sh /backups/starmem-TIMESTAMP.dump" >&2; exit 1 ;;
esac
drill="starmem_restore_drill_$(date -u +%Y%m%d%H%M%S)"
createdb "$drill"
trap 'dropdb --if-exists "$drill"' EXIT
pg_restore --no-owner --no-acl --exit-on-error --dbname="$drill" "$archive"
psql --dbname="$drill" --no-psqlrc --set=ON_ERROR_STOP=1 --command="
  SELECT 'users' AS entity,count(*) FROM users
  UNION ALL SELECT 'projects',count(*) FROM projects
  UNION ALL SELECT 'memories',count(*) FROM memories
  UNION ALL SELECT 'audit',count(*) FROM audit;"
echo "StarMem restore drill passed."
