#!/usr/bin/env bash
# Prueba de punta a punta del conector MCP contra Supabase local:
# usuario real -> enlace creado por RPC -> llamadas MCP -> datos visibles por la API con RLS.
# Requiere: supabase start (con edge-runtime) y supabase functions serve en marcha.
set -euo pipefail

eval "$(supabase status -o env | sed 's/^/export /')"
API="${API_URL:?}"
ANON="${ANON_KEY:-${PUBLISHABLE_KEY:?}}"
SERVICIO="${SERVICE_ROLE_KEY:-${SECRET_KEY:?}}"
fallo() { echo "FALLO: $*" >&2; exit 1; }

# Usuario de prueba
curl -sf "$API/auth/v1/admin/users" -H "apikey: $SERVICIO" -H "Authorization: Bearer $SERVICIO" \
  -H 'Content-Type: application/json' -d '{"email":"ci@example.com","password":"clave-de-prueba-1","email_confirm":true}' >/dev/null
JWT=$(curl -sf "$API/auth/v1/token?grant_type=password" -H "apikey: $ANON" -H 'Content-Type: application/json' \
  -d '{"email":"ci@example.com","password":"clave-de-prueba-1"}' | jq -r .access_token)
[ -n "$JWT" ] && [ "$JWT" != null ] || fallo "no se pudo iniciar sesión"

TOKEN=$(curl -sf "$API/rest/v1/rpc/asistente_crear_enlace" -H "apikey: $ANON" -H "Authorization: Bearer $JWT" \
  -H 'Content-Type: application/json' -d '{"p_nombre":"CI"}' | jq -r .)
[ ${#TOKEN} -ge 40 ] || fallo "token no válido"
MCP="$API/functions/v1/asistente/$TOKEN"

llamar() { curl -s "$1" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d "$2"; }

# Espera a que la función arranque
for i in $(seq 1 60); do
  codigo=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$MCP" -H 'Content-Type: application/json' \
    -d '{"jsonrpc":"2.0","id":0,"method":"ping"}' || true)
  [ "$codigo" = 200 ] && break
  sleep 2
done
[ "$codigo" = 200 ] || fallo "la función no responde (HTTP $codigo)"

r=$(llamar "$MCP" '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"ci","version":"1"}}}')
[ "$(echo "$r" | jq -r .result.serverInfo.name)" = agenda ] || fallo "initialize: $r"
[ "$(echo "$r" | jq -r .result.protocolVersion)" = 2025-06-18 ] || fallo "versión: $r"
echo "✔ initialize"

codigo=$(curl -s -o /dev/null -w '%{http_code}' "$MCP" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","method":"notifications/initialized"}')
[ "$codigo" = 202 ] || fallo "notificación devolvió $codigo"
echo "✔ notificación 202"

n=$(llamar "$MCP" '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | jq '.result.tools | length')
[ "$n" = 26 ] || fallo "tools/list devolvió $n herramientas"
echo "✔ tools/list ($n)"

r=$(llamar "$MCP" '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"crear_evento","arguments":{"titulo":"Revisión del coche","inicio":"2026-12-10T09:30","lugar":"Taller"}}}')
[ "$(echo "$r" | jq -r '.result.isError // false')" = false ] || fallo "crear_evento: $r"
ID=$(echo "$r" | jq -r '.result.content[0].text | fromjson | .creado.id')
echo "✔ crear_evento ($ID)"

# El evento es del usuario y lo ve la app (API con RLS); updated_at lo puso el servidor.
fila=$(curl -sf "$API/rest/v1/events?id=eq.$ID&select=title,start_at,updated_at,deleted_at" -H "apikey: $ANON" -H "Authorization: Bearer $JWT")
[ "$(echo "$fila" | jq -r '.[0].title')" = "Revisión del coche" ] || fallo "la app no ve el evento: $fila"
[ "$(echo "$fila" | jq -r '.[0].start_at')" = "2026-12-10T08:30:00+00:00" ] || fallo "hora mal convertida: $fila"
echo "✔ visible por la app con RLS y hora de Madrid correcta"

r=$(llamar "$MCP" '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"ver_agenda","arguments":{"desde":"2026-12-10","hasta":"2026-12-10"}}}')
echo "$r" | jq -r '.result.content[0].text' | grep -q "Revisión del coche" || fallo "ver_agenda: $r"
echo "✔ ver_agenda"

r=$(llamar "$MCP" '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"crear_recordatorio","arguments":{"titulo":"Pedir cita","fecha":"2026-12-11"}}}')
[ "$(echo "$r" | jq -r '.result.isError // false')" = false ] || fallo "crear_recordatorio: $r"
r=$(llamar "$MCP" '{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"crear_nota","arguments":{"titulo":"Lista","contenido":"- Pan"}}}')
[ "$(echo "$r" | jq -r '.result.isError // false')" = false ] || fallo "crear_nota: $r"
echo "✔ crear_recordatorio y crear_nota"

r=$(llamar "$MCP" '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"crear_evento","arguments":{"titulo":"X","inicio":"mañana"}}}')
[ "$(echo "$r" | jq -r .result.isError)" = true ] || fallo "un dato no válido debería dar isError: $r"
echo "✔ error de uso con isError"

r=$(llamar "$MCP" '{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"borrar_evento","arguments":{"id":"'"$ID"'"}}}')
fila=$(curl -sf "$API/rest/v1/events?id=eq.$ID&select=trashed_at,deleted_at" -H "apikey: $ANON" -H "Authorization: Bearer $JWT")
[ "$(echo "$fila" | jq -r '.[0].trashed_at')" != null ] || fallo "borrar_evento no lo mandó a la papelera"
[ "$(echo "$fila" | jq -r '.[0].deleted_at')" = null ] || fallo "borrar_evento lo borró del todo"
echo "✔ borrar_evento (a la papelera)"
r=$(llamar "$MCP" '{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"restaurar","arguments":{"tipo":"evento","id":"'"$ID"'"}}}')
fila=$(curl -sf "$API/rest/v1/events?id=eq.$ID&select=trashed_at" -H "apikey: $ANON" -H "Authorization: Bearer $JWT")
[ "$(echo "$fila" | jq -r '.[0].trashed_at')" = null ] || fallo "restaurar no lo sacó de la papelera: $r"
echo "✔ restaurar"

codigo=$(curl -s -o /dev/null -w '%{http_code}' "$API/functions/v1/asistente/token-inventado-que-no-existe-0000000000000" \
  -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')
[ "$codigo" = 403 ] || fallo "un token inventado devolvió $codigo"
echo "✔ token inventado rechazado"

# Widget del iPhone: GET .../widget con el enlace propio del widget (solo lectura).
r=$(curl -sf "$MCP/widget")
echo "$r" | jq -e '.v == 1 and (.items | length) > 0' >/dev/null || fallo "widget con enlace de IA: $r"
WT=$(curl -sf "$API/rest/v1/rpc/widget_crear_enlace" -H "apikey: $ANON" -H "Authorization: Bearer $JWT"   -H 'Content-Type: application/json' -d '{}' | jq -r .)
[ ${#WT} -ge 40 ] || fallo "token de widget no válido"
r=$(curl -sf "$API/functions/v1/asistente/$WT/widget")
echo "$r" | jq -e '.v == 1 and ([.items[] | select(.k == "r")] | length) > 0' >/dev/null || fallo "widget: $r"
codigo=$(curl -s -o /dev/null -w '%{http_code}' "$API/functions/v1/asistente/$WT" -H 'Content-Type: application/json'   -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')
[ "$codigo" = 403 ] || fallo "el enlace del widget no debe servir para el conector (HTTP $codigo)"
WT2=$(curl -sf "$API/rest/v1/rpc/widget_crear_enlace" -H "apikey: $ANON" -H "Authorization: Bearer $JWT"   -H 'Content-Type: application/json' -d '{}' | jq -r .)
codigo=$(curl -s -o /dev/null -w '%{http_code}' "$API/functions/v1/asistente/$WT/widget")
[ "$codigo" = 403 ] || fallo "crear otro enlace de widget debe desactivar el anterior (HTTP $codigo)"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$API/functions/v1/asistente/$WT2/widget")" = 200 ] || fallo "widget nuevo"
echo "✔ widget (solo lectura, uno activo)"
CLAVE=$(printf 'clave-de-dispositivo-de-prueba' | sha256sum | cut -c1-64)
curl -sf "$API/rest/v1/rpc/widget_registrar" -H "apikey: $ANON" -H "Authorization: Bearer $JWT"   -H 'Content-Type: application/json' -d "{\"p_token\":\"$CLAVE\"}" >/dev/null || fallo "widget_registrar"
curl -sf "$API/rest/v1/rpc/widget_registrar" -H "apikey: $ANON" -H "Authorization: Bearer $JWT"   -H 'Content-Type: application/json' -d "{\"p_token\":\"$CLAVE\"}" >/dev/null || fallo "widget_registrar dos veces"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$API/functions/v1/asistente/$CLAVE/widget")" = 200 ] || fallo "widget con clave registrada"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$API/functions/v1/asistente/$WT2/widget")" = 200 ] || fallo "el registro no debe desactivar el enlace"
echo "✔ registro automático del iPhone"

# Desactivar el enlace lo corta.
idt=$(curl -sf "$API/rest/v1/ai_tokens?select=id&alcance=eq.ia" -H "apikey: $ANON" -H "Authorization: Bearer $JWT" | jq -r '.[0].id')
curl -sf "$API/rest/v1/rpc/asistente_revocar" -H "apikey: $ANON" -H "Authorization: Bearer $JWT" \
  -H 'Content-Type: application/json' -d "{\"p_id\":\"$idt\"}" >/dev/null
codigo=$(curl -s -o /dev/null -w '%{http_code}' "$MCP" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"ping"}')
[ "$codigo" = 403 ] || fallo "un enlace desactivado devolvió $codigo"
echo "✔ enlace desactivado rechazado"
echo "Todo correcto"
