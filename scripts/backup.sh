#!/usr/bin/env bash
set -euo pipefail
umask 077
dest=${1:?Informe um novo arquivo de destino .dump}
if [[ -e "$dest" ]]; then echo 'Destino já existe.' >&2; exit 1; fi
tmp=$(mktemp "${dest}.XXXXXX")
trap 'rm -f "$tmp"' EXIT
docker compose exec -T db pg_dump -U syswork_owner -d syswork --format=custom --no-owner > "$tmp"
docker compose exec -T db pg_restore --list < "$tmp" >/dev/null
ln "$tmp" "$dest"
echo 'Backup gravado e catálogo verificado.'
