# Pruebas locales — Mi Negocio 24/7

Fecha: 2026-12-04. Ejecutadas con `bash test-local.sh` contra el servidor local
en el puerto 3100, con base de datos temporal `/tmp/mn-test.db` (borrada al
inicio de cada corrida). La base que se entrega se crea vacía al arrancar;
estas pruebas **no dejan datos de prueba** en el código entregado.

**Resultado: 41 pruebas pasaron, 0 fallaron.**

## 1. Registro de dos negocios
- Registro del negocio A (Colmado La Esquina) → PASS
- Registro del negocio B (Salón Bella) → PASS
- Suscripción de A activa por 30 días al registrarse → PASS

## 2. Inicio y cierre de sesión
- Tras cerrar sesión, `/api/auth/me` rechaza la sesión (401) → PASS
- Inicio de sesión correcto de A → PASS
- Inicio de sesión con contraseña incorrecta rechazado (401) → PASS

## 3. Cliente, venta y gasto del negocio A
- Cliente creado (María Torres) → PASS
- Venta de RD$2,500 creada → PASS
- Gasto de RD$800 creado → PASS
- Panel: ventas del mes RD$2,500 → PASS
- Panel: gastos del mes RD$800 → PASS
- Panel: ganancia del mes **RD$1,700** (2,500 − 800) → PASS
- Historial del cliente: 1 venta, total comprado RD$2,500 → PASS

## 4. Aislamiento entre negocios
- El negocio B lista 0 clientes → PASS
- Acceso cruzado de B al cliente de A rechazado (404) → PASS
- Venta de B usando el cliente de A rechazada → PASS
- Panel de B: ganancia RD$0 (no ve los datos de A) → PASS

## 5. Propiedad del fundador
- Primera generación de código entrega un código → PASS
- Segunda generación de código rechazada → PASS
- Código incorrecto rechazado al reclamar → PASS
- Reclamación con el código correcto convierte a A en propietario → PASS
- Segunda reclamación (por B, con el mismo código) rechazada → PASS

## 6. Panel del propietario
- B (no propietario) rechazado del panel (403) → PASS
- A (propietario) ve el panel: 2 negocios registrados → PASS
- Ingresos confirmados iniciales: RD$0 → PASS

## 7. Pago confirmado extiende la suscripción 30 días
- Pago de RD$1,490 registrado por el propietario para B → PASS
- Suscripción de B extendida exactamente 30 días → PASS
- Ingresos confirmados ahora: RD$1,490 → PASS

## 8. Suscripción vencida = solo lectura (negocio C)
- Crear venta con suscripción vencida rechazado (403) → PASS
- Consultar el panel con suscripción vencida sigue permitido → PASS

## 9. Suspender bloquea el inicio de sesión
- Suspensión de B por el propietario → PASS
- Sesión activa de B invalidada tras suspender → PASS
- Inicio de sesión de B suspendido rechazado (403) → PASS
- Reactivación de B por el propietario → PASS
- Inicio de sesión de B funciona tras reactivar → PASS

## 10. Persistencia tras reiniciar el servidor
- Inicio de sesión de A tras reinicio → PASS
- Ganancia de RD$1,700 persiste tras reinicio → PASS
- La propiedad persiste tras reinicio (A sigue siendo propietario) → PASS

## 11. Arranque con `npm start`
- `npm start` responde en el puerto configurado (3101) → PASS
- Información pública: precio RD$1,490 → PASS
- Pago con tarjeta marcado como «en preparación» → PASS

## Cómo repetir las pruebas

```bash
bash test-local.sh
```
