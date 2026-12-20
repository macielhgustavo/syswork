#!/usr/bin/env bash
set -euo pipefail
umask 077
dest=${1:?Informe um novo arquivo de destino .dump}
if [[ -e "$dest" ]]; then echo 'Destino já existe.' >&2; exit 1; fi
tmp=$(mktemp "${dest}.XXXXXX")
trap 'rm -f "$tmp"' EXIT
if [[ "$dest" == *.gpg || -n "${SYSWORK_BACKUP_RECIPIENT:-}" ]]; then
  if [[ "$dest" != *.dump.gpg || ! "${SYSWORK_BACKUP_RECIPIENT:-}" =~ ^[0-9a-fA-F]{40}$ ]]; then
    echo 'Informe o fingerprint completo do destinatário e destino .dump.gpg.' >&2
    exit 1
  fi
  # O host de geração só precisa da chave pública. O dump não passa pelo disco.
  docker compose exec -T db pg_dump -U syswork_owner -d syswork --format=custom --no-owner </dev/null |
    gpg --batch --no-auto-key-locate --trust-model always --recipient "$SYSWORK_BACKUP_RECIPIENT" --encrypt > "$tmp"
  test -s "$tmp"
  ln "$tmp" "$dest"
  echo 'Backup cifrado. Validar catálogo e restauração no ambiente de recuperação.'
  exit 0
fi
docker compose exec -T db pg_dump -U syswork_owner -d syswork --format=custom --no-owner > "$tmp"
docker compose exec -T db pg_restore --list < "$tmp" >/dev/null
ln "$tmp" "$dest"
echo 'Backup gravado e catálogo verificado.'
