#!/bin/sh
set -eu

# NAP-S10: imprime los últimos reportes de la avatar o uno por ref.
# Uso: deploy/ver-reportes.sh [N] [ref]
# Lee deploy/compose.yml para el servicio, el usuario y la base; nunca lee .env.

dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
compose="$dir/compose.yml"

if [ ! -f "$compose" ]; then
  printf 'No se encontro %s\n' "$compose" >&2
  exit 1
fi
if ! command -v docker >/dev/null 2>&1; then
  echo 'docker no esta disponible' >&2
  exit 1
fi

project=$(sed -n 's/^name:[[:space:]]*//p' "$compose" | head -n 1)
db_service=$(awk '
  /^  [A-Za-z0-9_.-]+:[[:space:]]*$/ { service=$1; sub(/:$/, "", service) }
  /POSTGRES_USER:/ { print service; exit }
' "$compose")
db_user=$(sed -n 's/^[[:space:]]*POSTGRES_USER:[[:space:]]*//p' "$compose" | head -n 1)
db_name=$(sed -n 's/^[[:space:]]*POSTGRES_DB:[[:space:]]*//p' "$compose" | head -n 1)

[ -n "$project" ] || project=fiestapay
[ -n "$db_service" ] || db_service=db
[ -n "$db_name" ] || db_name=$db_user
if [ -z "$db_user" ]; then
  echo 'No se pudo leer POSTGRES_USER de deploy/compose.yml' >&2
  exit 1
fi
container="${project}-${db_service}-1"

n=${1:-5}
ref=${2:-}
case "$n" in
  ''|*[!0-9]*) echo 'N debe ser un entero positivo' >&2; exit 1 ;;
esac
if [ "$n" -lt 1 ] || [ "$n" -gt 200 ]; then
  echo 'N debe estar entre 1 y 200' >&2
  exit 1
fi
if [ -n "$ref" ]; then
  case "$ref" in
    ??????) ;;
    *) echo 'ref invalida: deben ser 6 caracteres A-Z0-9' >&2; exit 1 ;;
  esac
  case "$ref" in
    *[!A-Z0-9]*) echo 'ref invalida: deben ser 6 caracteres A-Z0-9' >&2; exit 1 ;;
  esac
fi

where=''
if [ -n "$ref" ]; then
  where="WHERE ref = '$ref'"
fi

sql=$(cat <<SQL
SELECT
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS "UTC"') || ' | ref=' || ref ||
  ' | ' || kind || ' | visitor=' || COALESCE(visitor, '-') ||
  ' | page=' || page || E'\n' ||
  '  events:' || E'\n' ||
  COALESCE((
    SELECT string_agg(
      '    ' || e.ord::text || '. t=' || COALESCE(e.item->>'t', '?') || 'ms type=' ||
      COALESCE(e.item->>'type', '?') || ' name=' || COALESCE(e.item->>'name', '?') ||
      COALESCE(' code=' || (e.item->>'code'), '') ||
      COALESCE(' ms=' || (e.item->>'ms'), ''),
      E'\n' ORDER BY e.ord
    )
    FROM jsonb_array_elements(COALESCE(payload->'events', '[]'::jsonb)) WITH ORDINALITY AS e(item, ord)
  ), '    (ninguno)') || E'\n' ||
  '  transcript:' || E'\n' ||
  COALESCE((
    SELECT string_agg(
      '    ' || t.ord::text || '. ' || COALESCE(t.item->>'role', '?') || ': ' || COALESCE(t.item->>'text', ''),
      E'\n' ORDER BY t.ord
    )
    FROM jsonb_array_elements(COALESCE(payload->'transcript', '[]'::jsonb)) WITH ORDINALITY AS t(item, ord)
  ), '    (no incluido)') ||
  CASE WHEN payload ? 'note' THEN E'\n  note: ' || (payload->>'note') ELSE '' END ||
  E'\n---'
FROM avatar_reports
$where
ORDER BY created_at DESC
LIMIT $n;
SQL
)

rows=$(printf '%s\n' "$sql" | docker exec -i "$container" psql -X -q -A -t -v ON_ERROR_STOP=1 -U "$db_user" -d "$db_name")
if [ -z "$rows" ]; then
  echo 'No hay reportes.'
else
  printf '%s\n' "$rows"
fi
