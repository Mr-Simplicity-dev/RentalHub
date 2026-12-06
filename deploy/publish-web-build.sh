#!/usr/bin/env bash
set -euo pipefail
umask 022

root="$(cd "$(dirname "$0")/.." && pwd)"
client="$root/client"
build="$client/build"
stage="$(mktemp -d "$client/.build-stage.XXXXXXXX")"
backup="$client/.build-backup.$(date +%Y%m%d%H%M%S).$$"

# mktemp creates mode 0700. Nginx must be able to traverse the public build.
chmod 755 "$stage"
npm --prefix "$client" run build -- --outDir "$stage"
test -s "$stage/index.html"
test -d "$stage/assets"

# Existing browser tabs may still request the previous hashed assets.
if [ -d "$build/assets" ]; then
  cp -an "$build/assets/." "$stage/assets/"
fi
if [ "$(id -u)" = 0 ] && id www-data >/dev/null 2>&1; then
  runuser -u www-data -- test -r "$stage/index.html"
  runuser -u www-data -- test -x "$stage/assets"
fi

if [ -d "$build" ]; then
  mv "$build" "$backup"
fi
if ! mv "$stage" "$build"; then
  if [ -d "$backup" ] && [ ! -e "$build" ]; then
    mv "$backup" "$build"
  fi
  exit 1
fi
printf 'Published readable web build. Rollback directory: %s\n' "$backup"
