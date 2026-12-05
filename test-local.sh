#!/bin/bash
# Pruebas locales de Mi Negocio 24/7 — corre contra un servidor de pruebas en el puerto 3100
# con base de datos temporal /tmp/mn-test.db (se borra al inicio). Uso: bash test-local.sh
set -u
BASE="http://127.0.0.1:3100"
DB="/tmp/mn-test.db"
PASS=0; FAIL=0
ok()   { echo "  PASS: $1"; PASS=$((PASS+1)); }
bad()  { echo "  FAIL: $1"; FAIL=$((FAIL+1)); }
check() { # check "descripción" "condición"
  if eval "$2"; then ok "$1"; else bad "$1"; fi
}

rm -f "$DB"
cd "$(dirname "$0")"
SESSION_SECRET="secreto-de-prueba-largo-y-aleatorio-123456" PORT=3100 DATABASE_PATH="$DB" node server.js > /tmp/mn-test-server.log 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
sleep 1.5

JA=/tmp/cookA.txt; JB=/tmp/cookB.txt; JC=/tmp/cookC.txt
rm -f $JA $JB $JC

echo "== 1. Registro de dos negocios =="
RA=$(curl -s -c $JA -X POST $BASE/api/auth/register -H 'Content-Type: application/json' \
  -d '{"business_name":"Colmado La Esquina","owner_name":"Ana Pérez","email":"ana@colmado.do","phone":"8095550101","password":"claveSegura1"}')
check "Registro negocio A (201)" "[ \"$(echo "$RA" | jq -r .user.business_name)\" = 'Colmado La Esquina' ]"
RB=$(curl -s -c $JB -X POST $BASE/api/auth/register -H 'Content-Type: application/json' \
  -d '{"business_name":"Salón Bella","owner_name":"Luis Gómez","email":"luis@salon.do","phone":"8095550202","password":"claveSegura2"}')
check "Registro negocio B (201)" "[ \"$(echo "$RB" | jq -r .user.business_name)\" = 'Salón Bella' ]"
check "Suscripción A activa 30 días" "[ \"$(echo "$RA" | jq -r .subscription.status)\" = 'active' ]"

echo "== 2. Inicio y cierre de sesión =="
curl -s -c $JA -X POST $BASE/api/auth/logout > /dev/null
ME1=$(curl -s -b $JA $BASE/api/auth/me)
check "Tras logout, /me rechaza (401)" "[ \"$(echo "$ME1" | jq -r .error)\" != 'null' ]"
LA=$(curl -s -c $JA -X POST $BASE/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"ana@colmado.do","password":"claveSegura1"}')
check "Login A correcto" "[ \"$(echo "$LA" | jq -r .user.email)\" = 'ana@colmado.do' ]"
LBAD=$(curl -s -X POST $BASE/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"ana@colmado.do","password":"claveMala"}')
check "Login con clave mala rechazado (401)" "[ \"$(echo "$LBAD" | jq -r .error)\" != 'null' ]"

echo "== 3. Cliente, venta RD\$2,500 y gasto RD\$800 del negocio A =="
CL=$(curl -s -b $JA -X POST $BASE/api/clients -H 'Content-Type: application/json' \
  -d '{"name":"María Torres","phone":"8295551111","email":"maria@correo.do","notes":"Clienta fiel"}')
CID=$(echo "$CL" | jq -r .client.id)
check "Cliente creado" "[ \"$CID\" != 'null' ] && [ \"$CID\" -gt 0 ]"
SA=$(curl -s -b $JA -X POST $BASE/api/sales -H 'Content-Type: application/json' \
  -d "{\"client_id\":$CID,\"description\":\"Venta de víveres\",\"amount\":2500}")
check "Venta RD\$2,500 creada" "[ \"$(echo "$SA" | jq -r .sale.amount)\" = '2500' ]"
GA=$(curl -s -b $JA -X POST $BASE/api/expenses -H 'Content-Type: application/json' \
  -d '{"description":"Compra de mercancía","amount":800}')
check "Gasto RD\$800 creado" "[ \"$(echo "$GA" | jq -r .expense.amount)\" = '800' ]"
DASH=$(curl -s -b $JA $BASE/api/dashboard)
check "Ganancia del mes = RD\$1,700" "[ \"$(echo "$DASH" | jq -r .profit_month)\" = '1700' ]"
check "Ventas del mes = RD\$2,500" "[ \"$(echo "$DASH" | jq -r .sales_month)\" = '2500' ]"
check "Gastos del mes = RD\$800" "[ \"$(echo "$DASH" | jq -r .expenses_month)\" = '800' ]"
DET=$(curl -s -b $JA $BASE/api/clients/$CID)
check "Historial del cliente: 1 venta, total RD\$2,500" \
  "[ \"$(echo "$DET" | jq -r '.sales | length')\" = '1' ] && [ \"$(echo "$DET" | jq -r .total_bought)\" = '2500' ]"

echo "== 4. Aislamiento entre negocios =="
LB=$(curl -s -b $JB $BASE/api/clients)
check "Negocio B lista 0 clientes" "[ \"$(echo "$LB" | jq -r '.clients | length')\" = '0' ]"
CROSS=$(curl -s -b $JB $BASE/api/clients/$CID)
check "Acceso cruzado de B al cliente de A rechazado (404)" "[ \"$(echo "$CROSS" | jq -r .error)\" != 'null' ]"
CROSS2=$(curl -s -b $JB -X POST $BASE/api/sales -H 'Content-Type: application/json' \
  -d "{\"client_id\":$CID,\"description\":\"Intento cruzado\",\"amount\":100}")
check "Venta de B con cliente de A rechazada" "[ \"$(echo "$CROSS2" | jq -r .error)\" != 'null' ]"
DBB=$(curl -s -b $JB $BASE/api/dashboard)
check "Panel de B: ganancia RD\$0" "[ \"$(echo "$DBB" | jq -r .profit_month)\" = '0' ]"

echo "== 5. Propiedad del fundador =="
GEN1=$(curl -s -b $JA -X POST $BASE/api/owner/generate-code)
CODE=$(echo "$GEN1" | jq -r .code)
check "Primera generación de código entrega un código" "[ -n \"$CODE\" ] && [ \"$CODE\" != 'null' ]"
GEN2=$(curl -s -b $JA -X POST $BASE/api/owner/generate-code)
check "Segunda generación rechazada" "[ \"$(echo "$GEN2" | jq -r .error)\" != 'null' ]"
WRONG=$(curl -s -b $JA -X POST $BASE/api/owner/claim -H 'Content-Type: application/json' -d '{"code":"MALO1234"}')
check "Código incorrecto rechazado" "[ \"$(echo "$WRONG" | jq -r .error)\" != 'null' ]"
CLM=$(curl -s -b $JA -X POST $BASE/api/owner/claim -H 'Content-Type: application/json' -d "{\"code\":\"$CODE\"}")
check "Reclamación correcta convierte a A en propietario" "[ \"$(echo "$CLM" | jq -r .user.is_owner)\" = 'true' ]"
CLM2=$(curl -s -b $JB -X POST $BASE/api/owner/claim -H 'Content-Type: application/json' -d "{\"code\":\"$CODE\"}")
check "Segunda reclamación (por B) rechazada" "[ \"$(echo "$CLM2" | jq -r .error)\" != 'null' ]"

echo "== 6. Panel de propietario: no-propietario rechazado =="
OVB=$(curl -s -b $JB $BASE/api/owner/overview)
check "B (no propietario) rechazado del panel (403)" "[ \"$(echo "$OVB" | jq -r .error)\" != 'null' ]"
OVA=$(curl -s -b $JA $BASE/api/owner/overview)
check "A (propietario) ve el panel: 2 negocios" "[ \"$(echo "$OVA" | jq -r .total_businesses)\" = '2' ]"
check "Ingresos confirmados iniciales RD\$0" "[ \"$(echo "$OVA" | jq -r .confirmed_revenue)\" = '0' ]"

echo "== 7. Pago confirmado extiende la suscripción 30 días =="
BID=$(echo "$RB" | jq -r .user.id)
SUB_BEFORE=$(curl -s -b $JB $BASE/api/subscription | jq -r .subscription.ends_at)
PAY=$(curl -s -b $JA -X POST $BASE/api/owner/payments -H 'Content-Type: application/json' \
  -d "{\"user_id\":$BID,\"amount\":1490,\"method\":\"transferencia\",\"note\":\"Pago mensual enero\"}")
check "Pago RD\$1,490 registrado" "[ \"$(echo "$PAY" | jq -r .ok)\" = 'true' ]"
SUB_AFTER=$(curl -s -b $JB $BASE/api/subscription | jq -r .subscription.ends_at)
DIFF_DAYS=$(python3 -c "from datetime import datetime; a=datetime.fromisoformat('$SUB_BEFORE'.replace('Z','+00:00')); b=datetime.fromisoformat('$SUB_AFTER'.replace('Z','+00:00')); print((b-a).days)")
check "Suscripción de B extendida 30 días" "[ \"$DIFF_DAYS\" = '30' ]"
OVA2=$(curl -s -b $JA $BASE/api/owner/overview)
check "Ingresos confirmados ahora RD\$1,490" "[ \"$(echo "$OVA2" | jq -r .confirmed_revenue)\" = '1490' ]"

echo "== 8. Suscripción vencida = solo lectura (negocio C) =="
RC=$(curl -s -c $JC -X POST $BASE/api/auth/register -H 'Content-Type: application/json' \
  -d '{"business_name":"Farmacia Salud","owner_name":"Carmen Ruiz","email":"carmen@farmacia.do","phone":"8095550303","password":"claveSegura3"}')
CID_C=$(echo "$RC" | jq -r .user.id)
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('$DB');db.prepare(\"UPDATE subscriptions SET ends_at='2020-01-01T00:00:00.000Z' WHERE user_id=?\").run($CID_C);"
MUT=$(curl -s -b $JC -X POST $BASE/api/sales -H 'Content-Type: application/json' -d '{"description":"Venta","amount":100}')
check "Venta con suscripción vencida rechazada (403)" "[ \"$(echo "$MUT" | jq -r .error)\" != 'null' ]"
READ=$(curl -s -b $JC $BASE/api/dashboard)
check "Lectura con suscripción vencida sigue permitida" "[ \"$(echo "$READ" | jq -r .month)\" != 'null' ]"

echo "== 9. Suspender bloquea el inicio de sesión =="
SUSP=$(curl -s -b $JA -X POST $BASE/api/owner/users/$BID/suspend)
check "Suspensión de B por el propietario" "[ \"$(echo "$SUSP" | jq -r .ok)\" = 'true' ]"
MEB=$(curl -s -b $JB $BASE/api/auth/me)
check "Sesión activa de B invalidada tras suspender" "[ \"$(echo "$MEB" | jq -r .error)\" != 'null' ]"
LB2=$(curl -s -X POST $BASE/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"luis@salon.do","password":"claveSegura2"}')
check "Login de B suspendido rechazado (403)" "[ \"$(echo "$LB2" | jq -r .error)\" != 'null' ]"
ACT=$(curl -s -b $JA -X POST $BASE/api/owner/users/$BID/activate)
check "Reactivación de B por el propietario" "[ \"$(echo "$ACT" | jq -r .ok)\" = 'true' ]"
LB3=$(curl -s -c $JB -X POST $BASE/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"luis@salon.do","password":"claveSegura2"}')
check "Login de B funciona tras reactivar" "[ \"$(echo "$LB3" | jq -r .user.email)\" = 'luis@salon.do' ]"

echo "== 10. Persistencia tras reiniciar el servidor =="
kill $SRV 2>/dev/null; wait $SRV 2>/dev/null
SESSION_SECRET="secreto-de-prueba-largo-y-aleatorio-123456" PORT=3100 DATABASE_PATH="$DB" node server.js > /tmp/mn-test-server2.log 2>&1 &
SRV=$!
sleep 1.5
LA2=$(curl -s -c $JA -X POST $BASE/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"ana@colmado.do","password":"claveSegura1"}')
check "Login de A tras reinicio" "[ \"$(echo "$LA2" | jq -r .user.email)\" = 'ana@colmado.do' ]"
DASH2=$(curl -s -b $JA $BASE/api/dashboard)
check "Ganancia RD\$1,700 persiste tras reinicio" "[ \"$(echo "$DASH2" | jq -r .profit_month)\" = '1700' ]"
OVA3=$(curl -s -b $JA $BASE/api/owner/overview)
check "Propiedad persiste tras reinicio (A sigue siendo propietario)" "[ \"$(echo "$LA2" | jq -r .user.is_owner)\" = 'true' ]"

echo "== 11. Arranque con npm start y puerto configurado =="
kill $SRV 2>/dev/null; wait $SRV 2>/dev/null
rm -f /tmp/mn-test2.db
SESSION_SECRET="secreto-de-prueba-largo-y-aleatorio-123456" PORT=3101 DATABASE_PATH=/tmp/mn-test2.db npm start > /tmp/mn-test-server3.log 2>&1 &
SRV=$!
sleep 2
PUB=$(curl -s http://127.0.0.1:3101/api/public-info)
check "npm start responde en el puerto 3101" "[ \"$(echo "$PUB" | jq -r .name)\" = 'Mi Negocio 24/7' ]"
check "Precio público RD\$1,490" "[ \"$(echo "$PUB" | jq -r .plan.price)\" = '1490' ]"
check "Pago con tarjeta marcado en preparación" "[ \"$(echo "$PUB" | jq -r .card_payment_status)\" = 'en preparación' ]"
kill $SRV 2>/dev/null; wait $SRV 2>/dev/null

echo ""
echo "RESULTADO: $PASS pasaron, $FAIL fallaron"
[ "$FAIL" -eq 0 ]
